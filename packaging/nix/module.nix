self:
{
  config,
  lib,
  pkgs,
  ...
}:

let
  cfg = config.programs.zsa-helper;
in
{
  options.programs.zsa-helper = {
    enable = lib.mkEnableOption "ZSA Helper, with the access to the keyboard that it needs";
    package = lib.mkOption {
      type = lib.types.package;
      default = self.packages.${pkgs.stdenv.hostPlatform.system}.default;
      defaultText = lib.literalMD "the one of the flake";
      description = "The package of ZSA Helper.";
    };
  };

  config = lib.mkIf cfg.enable {
    environment.systemPackages = [ cfg.package ];
    services.udev.packages = [ cfg.package ];
  };
}
