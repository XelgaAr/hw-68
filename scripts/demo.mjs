import { temporary } from './temporary.mjs'
import { serve } from '../src/runtime.mjs'

await serve(await temporary(), ':memory:')
