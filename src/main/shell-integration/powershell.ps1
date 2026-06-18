# Hiberterm shell integration for PowerShell.
# Emits OSC 633 sequences so Hiberterm tracks the live cwd and the last command.
# Dot-sourced at startup via:  powershell -NoExit -Command ". 'thisfile.ps1'"

if (-not $Global:__hiberterm_installed) {
    $Global:__hiberterm_installed = $true
    $Global:__hiberterm_original_prompt = $function:prompt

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
    Write-Host "  Hiberterm session protected — this tab will be restored after a reboot." -ForegroundColor DarkCyan
}
