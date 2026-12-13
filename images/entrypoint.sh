#!/bin/sh
# The behold image's entrypoint.
#   docker run IMAGE cold-start .          behold cold-start .
#   docker run IMAGE terraform apply ...   terraform
#   docker run IMAGE sh | git | choudoufu  that program as it is
# Before cold-start, serve and terraform it puts terraform on PATH:
# terraform.mjs finds one, or fetches it from its vendor's release site into the cache volume.
set -e

[ "${1:-}" = behold ] && shift

case "${1:-}" in
  sh | bash | git | choudoufu | node) exec "$@" ;;
esac

case " $* " in
  *" --help "* | *" -h "* | *" --status "*) ;;
  *)
    case "${1:-}" in
      cold-start | serve | terraform)
        dir=$(node /opt/behold/image/terraform.mjs "$@") || exit $?
        if [ -n "$dir" ]; then
          PATH="$dir:$PATH"
          export PATH
        fi
        ;;
    esac
    ;;
esac

[ "${1:-}" = terraform ] && exec "$@"
exec behold "$@"
