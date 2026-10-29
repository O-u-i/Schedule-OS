param(
    [Parameter(Mandatory = $true)][string]$Index,
    [Parameter(Mandatory = $true)][string]$Output,
    [string]$Executable = (Join-Path $PSScriptRoot '../src-tauri/target/release/personal-schedule-os.exe'),
    [switch]$Replace
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Executable -PathType Leaf)) {
    throw "ScheduleOS executable not found: $Executable. Build the application or pass -Executable."
}
$source = [IO.Path]::GetFullPath($Index)
$destination = [IO.Path]::GetFullPath($Output)
$arguments = @('--compile-reference', $source, $destination)
if ($Replace) { $arguments += '--replace' }
& $Executable @arguments
if ($LASTEXITCODE -ne 0) { throw "Reference compilation failed (exit $LASTEXITCODE)." }
