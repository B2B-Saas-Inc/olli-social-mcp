// The widgets are plain HTML read at run time, so the build copies them beside the bundle.
import { cpSync } from 'node:fs'

cpSync(new URL('../src/widgets/', import.meta.url), new URL('../dist/widgets/', import.meta.url), { recursive: true })
