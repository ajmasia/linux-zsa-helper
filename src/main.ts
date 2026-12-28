import GLib from 'gi://GLib';
import System from 'system';
import { createApplication } from './app/application.js';

GLib.set_prgname('zsa-helper');
GLib.set_application_name('ZSA Helper');

System.exit(await createApplication().runAsync([System.programInvocationName, ...ARGV]));
