import { register, projectModel } from './shared.ts';
import type { Discovery } from '../core/discovery.ts';
export { projectModel };
export const registerSynthetic = (api: Parameters<typeof register>[1], discovery: Discovery, options?: Parameters<typeof register>[3]) =>
  register('omp',api,discovery,options);
