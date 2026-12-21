import { useMutation } from '@tanstack/react-query'
import { api } from '@/api'
import { useConfirm } from '@/components/ui/confirm'

export function useOwnerSignOut() {
  const [dialog, confirm] = useConfirm()
  const signOut = useMutation({
    mutationFn: api.ownerSignOut,
    onSuccess: () => window.location.replace('/login'),
  })

  async function requestSignOut() {
    if (await confirm({ title: 'Sign out of Observer?', action: 'Sign out' })) signOut.mutate()
  }

  return { dialog, requestSignOut, isPending: signOut.isPending, error: signOut.error }
}
