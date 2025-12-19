declare module 'refurbish/vite' {
  export type RefurbishOptions = {
    include?: string | string[]
    exclude?: string | string[]
    importSource?: string
    enabled?: boolean
  }

  export function refurbish(options?: RefurbishOptions): any
}

