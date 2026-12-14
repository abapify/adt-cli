import { ControlPlaneContractError } from './types';

export function contractError(code: string, message: string): never {
  throw new ControlPlaneContractError(code, message);
}
