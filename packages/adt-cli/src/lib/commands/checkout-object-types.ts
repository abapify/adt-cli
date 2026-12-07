/** Canonical typed `checkout <type>` subcommands and their exact object types. */
export const CHECKOUT_OBJECT_TYPE_COMMANDS = {
  class: 'CLAS',
  interface: 'INTF',
  program: 'PROG',
  domain: 'DOMA',
  dataelement: 'DTEL',
  table: 'TABL',
  functiongroup: 'FUGR',
  ddl: 'DDLS',
  dcl: 'DCLS',
} as const;

export type CheckoutObjectTypeCommand =
  keyof typeof CHECKOUT_OBJECT_TYPE_COMMANDS;
