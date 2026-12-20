import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Base relativa: permite que la app funcione tanto en local como
  // publicada en GitHub Pages bajo /nexo-crm/ sin rutas absolutas rotas.
  base: './',
})
