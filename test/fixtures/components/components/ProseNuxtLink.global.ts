import { defineComponent, h } from 'vue'

export default defineComponent((_, { slots }) => () => h('span', { class: 'custom-link' }, slots.default?.()))
