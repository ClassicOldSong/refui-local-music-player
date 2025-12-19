import { computed } from 'refui/signal'

export default function ControlBtn({ 
  onClick, 
  title, 
  active, 
  primary,
  children 
}: { 
  onClick: () => void
  title?: string
  active?: any // signal or boolean
  primary?: boolean
  children: any 
}) {
  const className = computed(() => {
    const isActive = typeof active === 'function' ? active.value : active
    return `iconBtn${isActive ? ' active' : ''}${primary ? ' primary' : ''}`
  })

  return (
    <button
      class={className}
      on:click={onClick}
      title={title}
    >
      {children}
    </button>
  )
}
