#!/usr/bin/env sh
set -eu
: "${MENU_STORAGE_PATH:?Define MENU_STORAGE_PATH}"
: "${MENU_PROJECT:?Define MENU_PROJECT}"
: "${MENU_STORAGE_MOUNT:?Define the mounted filesystem (for example /mnt/data)}"
case "$MENU_PROJECT" in *[!a-z0-9-]*|''|-*) echo 'Invalid project' >&2; exit 1;; esac
mountpoint -q "$MENU_STORAGE_MOUNT" || { echo 'Storage disk is not mounted' >&2; exit 1; }
storage=$(realpath -m "$MENU_STORAGE_PATH")
mount=$(realpath "$MENU_STORAGE_MOUNT")
case "$storage/" in "$mount/"*) ;; *) echo 'Storage must be inside the verified mount' >&2; exit 1;; esac
# uid 1000 = Node, gid 1000 shared read access for Nginx group_add.
install -d -m 750 -o 1000 -g 1000 "$storage"
printf 'jpcfix-menu-v1\n' > "$storage/.jpcfix-menu-volume"
chmod 640 "$storage/.jpcfix-menu-volume"
chown 1000:1000 "$storage/.jpcfix-menu-volume"
for dir in private/nonces private/history public/catalog public/media/products public/media/branding public/media/covers; do
  install -d -m 750 -o 1000 -g 1000 "$storage/$MENU_PROJECT/$dir"
done
chown 1000:1000 "$storage/$MENU_PROJECT" "$storage/$MENU_PROJECT/private" "$storage/$MENU_PROJECT/public" "$storage/$MENU_PROJECT/public/media"
chmod 750 "$storage/$MENU_PROJECT" "$storage/$MENU_PROJECT/private" "$storage/$MENU_PROJECT/public" "$storage/$MENU_PROJECT/public/media"
echo 'Storage prepared; no existing files removed. Keep this disk mounted before starting services.'
