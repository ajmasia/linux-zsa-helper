# ZSA Helper for Linux

A floating overlay with the active layer of a ZSA Voyager keyboard, for GNOME 48 or later.

It is not an official app of ZSA.

## Installation

Plug the keyboard in again after installing the app, so that it can be read.

### Arch

```sh
git clone https://github.com/ajmasia/linux-zsa-helper.git
cd linux-zsa-helper/packaging/arch
makepkg -si
```

To update it, run `git pull` and `makepkg -si` again in that folder.

On Wayland, which is the usual in GNOME, the overlay needs `xorg-xwayland`. These are optional:

- `xdg-desktop-portal-gnome`, to pin the overlay with a shortcut.
- `gnome-shell-extension-appindicator`, for the icon in the top bar. Turn it on in the app Extensions.

To remove it: `sudo pacman -Rn zsa-helper`. Your settings and layouts stay.

## License

[GPL-3.0-or-later](LICENSE)
