#!/usr/bin/env sh
set -eu
: "${MENU_STORAGE_PATH:?Define source storage}"
: "${MENU_BACKUP_PATH:?Define backup directory on another disk or external mount}"
test -f "$MENU_STORAGE_PATH/.jpcfix-menu-volume" || { echo 'Storage sentinel absent' >&2; exit 1; }
mkdir -p "$MENU_BACKUP_PATH"
source_device=$(stat -c %d "$MENU_STORAGE_PATH")
backup_device=$(stat -c %d "$MENU_BACKUP_PATH")
test "$source_device" != "$backup_device" || { echo 'Backup must be on a different filesystem' >&2; exit 1; }
umask 077
stamp=$(date -u +%Y%m%dT%H%M%SZ)
tar -czf "$MENU_BACKUP_PATH/menu-$stamp.tar.gz" -C "$MENU_STORAGE_PATH" .
sha256sum "$MENU_BACKUP_PATH/menu-$stamp.tar.gz" > "$MENU_BACKUP_PATH/menu-$stamp.tar.gz.sha256"
echo 'Storage snapshot saved. Separately back up Turso and deployment secrets; verify restore.'
