import { createDOMRenderer } from 'refui/dom'
import { defaults } from 'refui/browser'
import App from './App'
import './styles.css'

const renderer = createDOMRenderer(defaults)
const root = document.getElementById('app')
if (!root) throw new Error('Missing #app root element')

renderer.render(root, App)

