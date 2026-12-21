import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { router } from '@/router'
import { OwnerAuthPage } from '@/pages/owner-auth-page'
import { RegistrationPage } from '@/pages/registration-page'
import './index.css'

const queryClient = new QueryClient()
const currentPath = window.location.pathname
const ownerPage = currentPath === '/setup' || currentPath === '/login'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {currentPath === '/activation' ? <RegistrationPage />
        : ownerPage ? <OwnerAuthPage setup={currentPath === '/setup'} /> : <RouterProvider router={router} />}
    </QueryClientProvider>
  </StrictMode>,
)
