/**
 * Shared contract for framework-independent TDA plugin factories.
 *
 * Host-specific loader wrappers may adapt this contract, but must keep their
 * loading lifecycle and disposal behavior explicit at that boundary.
 */
export interface TdaPlugin<TContext, THandle> {
  readonly name: string;
  apply(ctx: TContext): Promise<THandle>;
}
