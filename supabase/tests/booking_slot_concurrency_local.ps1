# Local-only concurrency test for booking slot protection.
# Run from the repository root in Windows PowerShell.
# Creates temporary rows in the local Docker database and cleans them up at the end.
$ErrorActionPreference = "Stop"
$container = "supabase_db_market-manager-v3"
$marketId = [guid]::NewGuid().ToString()
$sessionId = [guid]::NewGuid().ToString()
$bookingDate = "2099-01-03"
$vendorA = "__LOCAL_CONCURRENCY_A__"
$vendorB = "__LOCAL_CONCURRENCY_B__"

function Invoke-LocalSql([string]$Sql) {
  $Sql | docker exec -i $container psql -U postgres -d postgres -v ON_ERROR_STOP=1
  if ($LASTEXITCODE -ne 0) { throw "Local psql command failed with exit code $LASTEXITCODE" }
}

try {
  Invoke-LocalSql @"
INSERT INTO public.markets (id, name, is_active)
VALUES ('$marketId', '__LOCAL_CONCURRENCY_MARKET__', true);
INSERT INTO public.market_sessions (id, market_id, name, capacity, is_active)
VALUES ('$sessionId', '$marketId', '__LOCAL_CONCURRENCY_SESSION__', 2, true);
"@

  $sqlA = "INSERT INTO public.bookings (session_id, booking_date, slot_number, vendor_name_snapshot, payment_status) VALUES ('$sessionId', '$bookingDate', 1, '$vendorA', 'unpaid');"
  $sqlB = "INSERT INTO public.bookings (session_id, booking_date, slot_number, vendor_name_snapshot, payment_status) VALUES ('$sessionId', '$bookingDate', 1, '$vendorB', 'unpaid');"

  $jobA = Start-Job -ScriptBlock {
    param($c, $sql)
    $sql | docker exec -i $c psql -U postgres -d postgres -v ON_ERROR_STOP=1
    exit $LASTEXITCODE
  } -ArgumentList $container, $sqlA

  $jobB = Start-Job -ScriptBlock {
    param($c, $sql)
    $sql | docker exec -i $c psql -U postgres -d postgres -v ON_ERROR_STOP=1
    exit $LASTEXITCODE
  } -ArgumentList $container, $sqlB

  Wait-Job $jobA, $jobB | Out-Null
  $resultA = Receive-Job $jobA -ErrorAction SilentlyContinue
  $resultB = Receive-Job $jobB -ErrorAction SilentlyContinue
  $codeA = $jobA.ChildJobs[0].JobStateInfo.State
  $codeB = $jobB.ChildJobs[0].JobStateInfo.State
  Remove-Job $jobA, $jobB -Force

  $countSql = "SELECT count(*) FROM public.bookings WHERE session_id='$sessionId' AND booking_date='$bookingDate' AND slot_number=1;"
  $count = (docker exec $container psql -U postgres -d postgres -t -A -c $countSql).Trim()
  if ($LASTEXITCODE -ne 0) { throw "Could not verify concurrent booking count." }

  if ($count -ne "1") {
    throw "FAIL: expected exactly one winner for the same slot, found $count."
  }

  Write-Host "PASS: concurrent same-slot inserts left exactly one booking."
  Write-Host "One insert should succeed and the other should be rejected by the unique index."
}
finally {
  $cleanup = @"
DELETE FROM public.bookings WHERE session_id = '$sessionId';
DELETE FROM public.market_sessions WHERE id = '$sessionId';
DELETE FROM public.markets WHERE id = '$marketId';
"@
  try { Invoke-LocalSql $cleanup } catch { Write-Warning "Cleanup needs attention: $_" }
}
