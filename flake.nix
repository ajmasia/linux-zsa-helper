{
  description = "Overlay with the active layer of a ZSA Voyager keyboard";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";

  outputs =
    { self, nixpkgs }:
    let
      forSystems = nixpkgs.lib.genAttrs [
        "x86_64-linux"
        "aarch64-linux"
      ];
    in
    {
      packages = forSystems (system: {
        default = nixpkgs.legacyPackages.${system}.callPackage ./packaging/nix/package.nix {
          revision = self.shortRev or self.dirtyShortRev or null;
        };
      });

      nixosModules.default = import ./packaging/nix/module.nix self;

      checks = forSystems (system: {
        package = self.packages.${system}.default;
        module = nixpkgs.legacyPackages.${system}.callPackage ./packaging/nix/check.nix {
          module = self.nixosModules.default;
        };
      });
    };
}
