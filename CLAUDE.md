# linux-zsa-helper

GTK4 app for Linux that shows a floating overlay with the active layer of a ZSA Voyager keyboard.
Written in TypeScript on GJS. It is an app, not a GNOME Shell extension. Its siblings are
`macos-zsa-helper` and
`gnome-shell-extension-zsa-helper`.

## Commits

- Semantic and atomic, in English: [Conventional Commits](https://www.conventionalcommits.org),
  `type(scope): summary`.
- Short titles. Explain what changed and why in the body, only where the title is not enough.
- **No references to Claude or AI** in commits, tags, pull requests or code: no `Co-Authored-By`
  trailers and no "generated with" lines.
- Work goes in an issue branch and a pull request, never straight to `main`. The user merges.

## Versions and changelog

- [Semantic Versioning](https://semver.org), with `vX.Y.Z` tags.
- `CHANGELOG.md` follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Changes the user
  of the app notices go under `Unreleased`, written for that user.
- `package.json` has the version being prepared, or the last one published. Any commit other than a release has its own, which grows
  by itself (`0.1.0~dev12`): `packaging/version.sh` tells it to the packages and to the app. Tag the commit of a release before building it.
- A release is a `chore(release): X.Y.Z` commit that moves `Unreleased` to the new version and
  updates the version of the app.

## Development

- `pnpm build`, `pnpm typecheck`, `pnpm lint` and `pnpm test`. `pnpm start` opens the app in the session.
- `pnpm test:shell [folder] [checks]` checks the app and its overlay in headless GNOME Shells with a fake keyboard,
  isolated from the session, and leaves screenshots in the folder. Use it before trying anything in a real session.
- `pnpm deb` builds the package for Debian in `build/`, and `packaging/debian/check.sh` installs, starts and removes it in
  a container. `packaging/arch/PKGBUILD` builds the last commit, and `packaging/arch/check.sh` does the same with it.
  `packaging/install.sh` has the files of every package.
- `nix build` builds the flake, and `nix flake check` also starts the app in a NixOS virtual machine. After a change in
  `pnpm-lock.yaml`, the hash in `packaging/nix/package.nix` has to change too.
- `src/core/` is pure TypeScript, with no `gi://` imports, tested with Vitest (`tests/`). What needs GJS
  is tested with GJS (`tests-gjs/`).
- The overlay is a process of its own (`src/overlay/`), as it needs X11 and the window does not. The app
  decides what it shows and when (`src/core/overlay/`), and it only draws it.
- Apps are not told where the pointer or the focus is. The overlay finds the screen in use by showing a window of one pixel that cannot be
  seen, which GNOME puts there (`src/overlay/pointer-screen.ts`).
- What the user can change is in `data/dev.ajmasia.ZsaHelper.gschema.xml`, which `pnpm build` compiles. Key presses
  only go to the overlay, as the places to light up, while it is visible, and to the preferences while the user chooses a key there, whose
  place is saved: never save, log or send them elsewhere. Any X11 app can
  see the window of the overlay, and the switch of the light says so.
- The global shortcut comes from the desktop portal, which only takes apps with a desktop file: from the code alone,
  the window says that the app is not installed. GNOME 48 loses the keys changed in its settings until the next
  login, so the app asks for a new shortcut to change them.
- GNOME freezes the screen as soon as the key for a screenshot is typed. To be gone in time, the app takes that shortcut from GNOME, only with
  its switch on, and gives it back when it ends (`src/app/screenshot-takeover.ts`). Never leave the user without it.
- The icon of the top bar is spoken over D-Bus (StatusNotifierItem and `com.canonical.dbusmenu`), as the libraries for it
  need GTK 3. GNOME draws it only with the AppIndicator extension: `pnpm test:shell` uses the one of the computer in the
  check `tray`. Keep the items of the menu fixed and hide them: the extension adds new ones late, once it is open.
- Layouts come from the public API of Oryx, without an account, and are saved in
  `~/.local/share/zsa-helper/layouts`. Tests never use the network.
- Only read-only commands, pairing and turning on the base layer again when the keyboard returns are sent to it. The keyboard
  does not save that layer, and the user can switch it off. Never change its lights or settings.

## License

GPL-3.0-or-later.
