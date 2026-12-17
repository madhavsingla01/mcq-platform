import { registerHooks } from 'node:module';

// Node tests load TypeScript sources that use Vite or NodeNext import specifiers.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const relative = specifier.startsWith('./') || specifier.startsWith('../');
      if (!relative || error.code !== 'ERR_MODULE_NOT_FOUND') throw error;

      const base = specifier.replace(/\.[mc]?[jt]sx?$/, '');
      for (const extension of ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']) {
        try {
          return nextResolve(base + extension, context);
        } catch (candidateError) {
          if (candidateError.code !== 'ERR_MODULE_NOT_FOUND') throw candidateError;
        }
      }
      throw error;
    }
  },
});
