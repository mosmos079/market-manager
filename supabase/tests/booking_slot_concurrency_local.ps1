# Local-only concurrency tests for booking slot protection.
# Run from the repository root in Windows PowerShell.
# Temporary test rows are removed in finally.
$ErrorActionPreference = "Stop"
$container = "supabase_db_market-manager-v3"
$marketId = [guid]::NewGuid().ToString()
$sessionId = [guid]::NewGuid().ToString()
$bookingDate = "2099-01-03"

function Invoke-LocalSql([string]$Sql) {
  $output = $Sql | docker exec -i $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 2>&1
  $code = $LASTEXITCODE
  if ($code -ne 0) { throw "Local psql failed ($code): $($output -join "`n")" }
  return $output
}

function Start-InsertJob([string]$Sql) {
  return Start-Job -ScriptBlock {
    param($c, $statement)
    $output = $statement | docker exec -i $c psql -U postgres -d postgres -v ON_ERROR_STOP=1 2>&1
    $code = $LASTEXITCODE
    [pscustomobject]@{ ExitCode = $code; Output = ($output -join "`n") }
  } -ArgumentList $container, $Sql
}

try {
  Invoke-LocalSql @"
INSERT INTO public.markets (id, name, is_active)
VALUES ('$marketId', '__LOCAL_CONCURRENCY_MARKET__', true);
INSERT INTO public.market_sessions (id, market_id, name, capacity, is_active)
VALUES ('$sessionId', '$marketId', '__LOCAL_CONCURRENCY_SESSION__', 2, true);
"@ | Out-Null

  # Case 1: two concurrent inserts compete for the exact same slot.
  $sameA = "INSERT INTO public.bookings (session_id, booking_date, slot_number, vendor_name_snapshot, payment_status) VALUES ('$sessionId', '$bookingDate', 1, '__LOCAL_CONCURRENCY_SAME_A__', 'unpaid');"
  $sameB = "INSERT INTO public.bookings (session_id, booking_date, slot_number, vendor_name_snapshot, payment_status) VALUES ('$sessionId', '$bookingDate', 1, '__LOCAL_CONCURRENCY_SAME_B__', 'unpaid');"
  $jobA = Start-InsertJob $sameA
  $jobB = Start-InsertJob $sameB
  Wait-Job $jobA, $jobB | Out-Null
  $outA = Receive-Job $jobA
  $outB = Receive-Job $jobB
  Remove-Job $jobA, $jobB -Force
  $results = @($outA, $outB)
  $successes = @($results | Where-Object { $_.ExitCode -eq 0 }).Count
  $failures = @($results | Where-Object { $_.ExitCode -ne 0 }).Count
  if ($successes -ne 1 -or $failures -ne 1) {
    throw "FAIL same-slot race: expected one success and one rejection. A=$($outA | ConvertTo-Json -Compress) B=$($outB | ConvertTo-Json -Compress)"
  }
  $sameCount = (docker exec $container psql -U postgres -d postgres -t -A -c "SELECT count(*) FROM public.bookings WHERE session_id='$sessionId' AND booking_date='$bookingDate' AND slot_number=1;").Trim()
  if ($LASTEXITCODE -ne 0 -or $sameCount -ne "1") { throw "FAIL same-slot race: expected one stored row, found $sameCount." }
  Write-Host "PASS: same-slot race produced exactly one success and one unique-index rejection."

  # Case 2: concurrent inserts for different valid slots must both succeed.
  $diffA = "INSERT INTO public.bookings (session_id, booking_date, slot_number, vendor_name_snapshot, payment_status) VALUES ('$sessionId', '$bookingDate', 1, '__LOCAL_CONCURRENCY_DIFF_A__', 'unpaid');"
  $diffB = "INSERT INTO public.bookings (session_id, booking_date, slot_number, vendor_name_snapshot, payment_status) VALUES ('$sessionId', '$bookingDate', 2, '__LOCAL_CONCURRENCY_DIFF_B__', 'unpaid');"
  # Remove the winner from case 1, then race two distinct slots.
  Invoke-LocalSql "DELETE FROM public.bookings WHERE session_id='$sessionId' AND booking_date='$bookingDate';" | Out-Null
  $jobA = Start-InsertJob $diffA
  $jobB = Start-InsertJob $diffB
  Wait-Job $jobA, $jobB | Out-Null
  $outA = Receive-Job $jobA
  $outB = Receive-Job $jobB
  Remove-Job $jobA, $jobB -Force
  if ($outA.ExitCode -ne 0 -or $outB.ExitCode -ne 0) {
    throw "FAIL different-slot race: both valid slots should succeed. A=$($outA | ConvertTo-Json -Compress) B=$($outB | ConvertTo-Json -Compress)"
  }
  $diffCount = (docker exec $container psql -U postgres -d postgres -t -A -c "SELECT count(*) FROM public.bookings WHERE session_id='$sessionId' AND booking_date='$bookingDate';").Trim()
  if ($LASTEXITCODE -ne 0 -or $diffCount -ne "2") { throw "FAIL different-slot race: expected two rows, found $diffCount." }
  Write-Host "PASS: different-slot race accepted both valid bookings."
}
finally {
  Invoke-LocalSql @"
DELETE FROM public.bookings WHERE session_id = '$sessionId';
DELETE FROM public.market_sessions WHERE id = '$sessionId';
DELETE FROM public.markets WHERE id = '$marketId';
"@ | Out-Null
}
