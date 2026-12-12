import { configuredStore, serve } from './src/runtime.mjs'

await serve(await configuredStore())
