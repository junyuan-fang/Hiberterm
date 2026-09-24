# Hiberterm shell integration for bash (Git Bash / WSL / busybox).
# Sourced via:  bash --rcfile thisfile -i
# Emits OSC 633 sequences so Hiberterm tracks the live cwd and last command.

# Load the user's normal environment first so nothing is lost.
if [ -f /etc/profile ]; then . /etc/profile; fi
if [ -f "$HOME/.bashrc" ]; then . "$HOME/.bashrc"; fi

__hiberterm_report() {
  local exit_code=$?
  printf '\033]633;P;Cwd=%s\007' "$PWD"
  local last
  last=$(HISTTIMEFORMAT= history 1 2>/dev/null | sed 's/^ *[0-9]* *//')
  if [ -n "$last" ]; then
    printf '\033]633;E;%s\007' "$last"
  fi
  return $exit_code
}

case "$PROMPT_COMMAND" in
  *__hiberterm_report*) ;;
  *) PROMPT_COMMAND="__hiberterm_report${PROMPT_COMMAND:+;$PROMPT_COMMAND}" ;;
esac

printf '\033[36m  Hiberterm: session protected - this tab will be restored after a reboot.\033[0m\n'
