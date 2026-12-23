import { parseFrontMatter } from 'remark-mdc'
import { defineTransformer } from './utils'

// Optional document start marker (`---`), along with the comments, blank lines and `%YAML 1.2` directive before it.
// Other directives (e.g. `%YAML 1.1` or `%TAG`) change how the values are parsed, so they can't be dropped.
const DOCUMENT_START = /^\uFEFF?(?:(?:[ \t]*(?:#.*)?|%YAML[ \t]+1\.2[ \t]*(?:#.*)?)\r?\n)*---[ \t]*(?:#.*)?\r?\n/

export default defineTransformer({
  name: 'Yaml',
  extensions: ['.yml', '.yaml'],
  parse: (file) => {
    const { id, body } = file
    // The content is wrapped in front matter delimiters, its own marker would end the front matter early
    const content = String(body).replace(DOCUMENT_START, '')
    const { data } = parseFrontMatter(`---\n${content}\n---`)

    // Keep array contents under `body` key
    let parsed = data
    if (Array.isArray(data)) {
      console.warn(`YAML array is not supported in ${id}, moving the array into the \`body\` key`)
      parsed = { body: data }
    }

    return {
      ...parsed,
      id,
    }
  },
})
