# Hiberterm shell integration for PowerShell.
# Emits OSC 633 sequences so Hiberterm tracks the live cwd and the last command.
# Dot-sourced at startup via:  powershell -NoExit -Command ". 'thisfile.ps1'"
#
# NOTE: keep this file ASCII-only. Windows PowerShell 5.1 reads scripts using the
# system ANSI code page (e.g. GBK) when there is no BOM, so non-ASCII literals
# here would render as mojibake. Runtime output is UTF-8 (set below).

if (-not $Global:__hiberterm_installed) {
    $Global:__hiberterm_installed = $true
    $Global:__hiberterm_original_prompt = $function:prompt

    # Make the console speak UTF-8 so program output renders correctly in xterm.
    try {
        [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
        $OutputEncoding = [System.Text.Encoding]::UTF8
    } catch { }

    function global:prompt {
        $ESC = [char]27
        $BEL = [char]7
        try {
            $cwd = (Get-Location).ProviderPath
            if ($cwd) {
                [Console]::Write("$ESC]633;P;Cwd=$cwd$BEL")
            }
            $last = (Get-History -Count 1 -ErrorAction SilentlyContinue).CommandLine
            if ($last) {
                $enc = ($last -replace "`r", ' ') -replace "`n", ' '
                [Console]::Write("$ESC]633;E;$enc$BEL")
            }
        } catch { }

        if ($Global:__hiberterm_original_prompt) {
            & $Global:__hiberterm_original_prompt
        } else {
            "PS $(Get-Location)> "
        }
    }

    # Friendly banner so the user knows the session is being protected.
    # (ASCII only - see note above.)
    Write-Host "  Hiberterm: session protected - this tab will be restored after a reboot." -ForegroundColor DarkCyan
}
