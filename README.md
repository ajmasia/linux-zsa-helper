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

### NixOS

Add the flake to the one of your system, and its module, which also gives access to the keyboard:

```nix
{
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
  inputs.zsa-helper.url = "github:ajmasia/linux-zsa-helper";

  outputs = { nixpkgs, zsa-helper, ... }: {
    nixosConfigurations.my-computer = nixpkgs.lib.nixosSystem {
      system = "x86_64-linux";
      modules = [
        ./configuration.nix
        zsa-helper.nixosModules.default
        { programs.zsa-helper.enable = true; }
      ];
    };
  };
}
```

For the icon in the top bar, add `pkgs.gnomeExtensions.appindicator` to your packages and turn it on in the app Extensions.

To update it, run `nix flake update zsa-helper` and rebuild your system.

`nix run github:ajmasia/linux-zsa-helper` starts it without installing it. The keyboard can only be read if something else gives
access to it, such as the rules of ZSA, and it cannot open at login.

## License

[GPL-3.0-or-later](LICENSE)
