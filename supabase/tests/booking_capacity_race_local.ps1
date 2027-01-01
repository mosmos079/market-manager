# Local-only race test: booking insert vs session capacity reduction.
# Run from repository root in Windows PowerShell. Temporary rows are cleaned up.
$ErrorActionPreference = "Stop"
$container = "supabase_db_market-manager-v3"
$marketId = [guid]::NewGuid().ToString()
$sessionId = [guid]::NewGuid().ToString()
$bookingDate = "2099-01-04"

function Invoke-LocalSql([string]$Sql) {
  $output = $Sql | docker exec -i $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 2>&1
  $code = $LASTEXITCODE
  if ($code -ne 0) { throw "Local psql failed ($code): $($output -join "`n")" }
  return $output
}

function Start-SqlJob([string]$Sql) {
  Start-Job -ScriptBlock {
    param($c, $statement)
    $output = $statement | docker exec -i $c psql -U postgres -d postgres -v ON_ERROR_STOP=1 2>&1
    [pscustomobject]@{ ExitCode = $LASTEXITCODE; Output = ($output -join "`n") }
  } -ArgumentList $container, $Sql
}

try {
  Invoke-LocalSql @"
INSERT INTO public.markets (id, name, is_active)
VALUES ('$marketId', '__LOCAL_CAPACITY_RACE_MARKET__', true);
INSERT INTO public.market_sessions (id, market_id, name, capacity, is_active)
VALUES ('$sessionId', '$marketId', '__LOCAL_CAPACITY_RACE_SESSION__', 2, true);
"@ | Out-Null

  # The insert obtains the session row lock, then holds it briefly.
  $insertSql = @"
BEGIN;
INSERT INTO public.bookings (session_id, booking_date, slot_number, vendor_name_snapshot, payment_status)
VALUES ('$sessionId', '$bookingDate', 2, '__LOCAL_CAPACITY_RACE_VENDOR__', 'unpaid');
SELECT pg_sleep(2);
COMMIT;
"@
  $shrinkSql = @"
SELECT pg_sleep(0.5);
UPDATE public.market_sessions SET capacity = 1 WHERE id = '$sessionId';
"@

  $insertJob = Start-SqlJob $insertSql
  $shrinkJob = Start-SqlJob $shrinkSql
  Wait-Job $insertJob, $shrinkJob | Out-Null
  $insertResult = Receive-Job $insertJob
  $shrinkResult = Receive-Job $shrinkJob
  Remove-Job $insertJob, $shrinkJob -Force

  $state = (docker exec $container psql -U postgres -d postgres -t -A -F "|" -c "SELECT s.capacity, count(b.id), coalesce(bool_or(b.slot_number > s.capacity), false) FROM public.market_sessions s LEFT JOIN public.bookings b ON b.session_id=s.id WHERE s.id='$sessionId' GROUP BY s.capacity;").Trim()
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($state)) { throw "Could not inspect final capacity/booking state." }

  $parts = $state.Split("|")
  $capacity = [int]$parts[0]
  $overCapacity = $parts[2] -eq "t"
  if ($overCapacity) {
    throw "FAIL: race left a booking above session capacity. Final state: $state"
  }

  Write-Host "PASS: no over-capacity booking after concurrent insert/reduction race."
  Write-Host "Insert exit=$($insertResult.ExitCode); capacity update exit=$($shrinkResult.ExitCode); final capacity/booking count/over-capacity=$state"
}
finally {
  Invoke-LocalSql @"
DELETE FROM public.bookings WHERE session_id = '$sessionId';
DELETE FROM public.market_sessions WHERE id = '$sessionId';
DELETE FROM public.markets WHERE id = '$marketId';
"@ | Out-Null
}
