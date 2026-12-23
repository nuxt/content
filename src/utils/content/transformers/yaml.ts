import { parseFrontMatter } from 'remark-mdc'
import { defineTransformer } from './utils'

// Optional document start marker (`---`), along with the comments, directives and blank lines before it
const DOCUMENT_START = /^\uFEFF?(?:[ \t]*(?:[#%].*)?\r?\n)*---[ \t]*(?:#.*)?\r?\n/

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
