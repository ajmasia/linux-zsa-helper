{
  lib,
  stdenvNoCC,
  fetchPnpmDeps,
  gjs,
  glib,
  glib-networking,
  gobject-introspection,
  gtk4,
  libadwaita,
  libsoup_3,
  nodejs,
  pnpm_10,
  pnpmConfigHook,
  sqlite,
  wrapGAppsHook4,
  # The commit, as Nix builds without the history that the version comes from.
  revision ? null,
}:

let
  files =
    paths:
    lib.fileset.toSource {
      root = ../..;
      fileset = lib.fileset.unions paths;
    };
  dependencies = [
    ../../package.json
    ../../pnpm-lock.yaml
    ../../pnpm-workspace.yaml
  ];
in
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "zsa-helper";
  version =
    (lib.importJSON ../../package.json).version + lib.optionalString (revision != null) "+${revision}";

  src = files (
    dependencies
    ++ [
      ../../data
      ../../packaging/install.sh
      ../../packaging/version.sh
      ../../src
      ../../tsconfig.json
    ]
  );

  pnpmDeps = fetchPnpmDeps {
    inherit (finalAttrs) pname;
    # Not the one of the app, which would download them again for each commit.
    version = "0";
    src = files dependencies;
    pnpm = pnpm_10;
    fetcherVersion = 3;
    # It changes with `pnpm-lock.yaml`. With `lib.fakeHash`, the build tells the new one.
    hash = "sha256-+VDjY8e+neZdTfnxkmw455gBIneaN+XDq6k1RU+B9sA=";
  };

  nativeBuildInputs = [
    glib
    gobject-introspection
    nodejs
    pnpm_10
    pnpmConfigHook
    wrapGAppsHook4
  ];
  buildInputs = [
    gjs
    # Without it, there is no TLS to download the layouts.
    glib-networking
    gtk4
    libadwaita
    libsoup_3
  ];

  dontBuild = true;
  installPhase = ''
    runHook preInstall
    patchShebangs packaging
    packaging/install.sh / "$out"
    echo "$version" >"$out/share/zsa-helper/version"
    # The desktop does not look for icons in the store: the app tells it where they are.
    install -Dm644 data/icons/*-symbolic.svg -t "$out/share/zsa-helper/icons"
    glib-compile-schemas --strict "$out/share/glib-2.0/schemas"
    runHook postInstall
  '';
  # The app starts its overlay with `gjs`, and reads the layouts of Keymapp with `sqlite3`.
  preFixup = ''
    gappsWrapperArgs+=(--prefix PATH : ${
      lib.makeBinPath [
        gjs
        sqlite
      ]
    })
  '';

  meta = {
    description = "Overlay with the active layer of a ZSA Voyager keyboard";
    homepage = "https://github.com/ajmasia/linux-zsa-helper";
    license = lib.licenses.gpl3Plus;
    mainProgram = "zsa-helper";
    platforms = lib.platforms.linux;
  };
})
