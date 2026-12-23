import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CodeForm, ConnectionActions, DemoButton, LogoutButton, NewConnectionForm } from '@/components/actions'
import { answer, fetchMock, lastRequest, router } from '../helpers/browser'

vi.mock('next/navigation', () => ({ useRouter: () => router }))
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('buttons and forms', () => {
  it('logs out', async () => {
    answer(204)
    render(<LogoutButton />)
    click('Log out')
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'))
    expect(lastRequest()).toEqual(['POST', '/api/auth/logout', undefined])
  })

  it('opens the demo', async () => {
    answer(201, { connection: { id: 'demo-1' } })
    render(<DemoButton />)
    click('Try the demo')
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/connections/demo-1'))
  })

  it('creates a connection in the chosen region', async () => {
    answer(201, { connection: { id: 'c-1' } })
    render(<NewConnectionForm />)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Production' } })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'eu-west-1' } })
    click('Continue')
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/connections/c-1'))
    expect(lastRequest()).toEqual(['POST', '/api/connections', { name: 'Production', region: 'eu-west-1' }])
  })

  it('asks about saving logs without choosing for the user', async () => {
    render(<CodeForm id="c-1" />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'whatbroke1|x' } })
    const form = document.querySelector('form')!
    expect(form.checkValidity()).toBe(false)
    fireEvent.click(screen.getByRole('radio', { name: /^No, only/ }))
    expect(form.checkValidity()).toBe(true)
    answer(200, { connection: { id: 'c-1' } })
    click('Test and connect')
    await waitFor(() => expect(router.refresh).toHaveBeenCalled())
    expect(lastRequest()[2]).toEqual({ code: 'whatbroke1|x', saveLogs: false })
  })

  it('sends the connection code, and keeps the answers when AWS refuses', async () => {
    answer(400, { error: 'AWS refused access.' })
    render(<CodeForm id="c-1" />)
    const box = screen.getByRole<HTMLTextAreaElement>('textbox')
    fireEvent.change(box, { target: { value: 'whatbroke1|x' } })
    fireEvent.click(screen.getByRole('radio', { name: /^Yes, save/ }))
    click('Test and connect')
    expect((await screen.findByRole('alert')).textContent).toBe('AWS refused access.')
    expect(lastRequest()).toEqual(['POST', '/api/connections/c-1/connect', { code: 'whatbroke1|x', saveLogs: true }])
    expect(box.value).toBe('whatbroke1|x')
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /^Yes, save/ }).checked).toBe(true)
    expect(router.refresh).not.toHaveBeenCalled()
  })

  it('reloads the page after checking servers, even when the check fails', async () => {
    answer(500, { error: 'Something went wrong.' })
    render(<ConnectionActions id="c-1" demo={false} canRefresh />)
    click('Check servers again')
    await screen.findByRole('alert')
    expect(router.refresh).toHaveBeenCalled()
  })

  it('removes a connection only after the user says yes', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false)
    render(<ConnectionActions id="c-1" demo={false} canRefresh={false} />)
    expect(screen.queryByText('Check servers again')).toBeNull()
    click('Remove')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(confirm.mock.lastCall![0]).toContain('delete the stack')

    confirm.mockReturnValueOnce(true)
    answer(204)
    click('Remove')
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/connections'))
    expect(lastRequest()).toEqual(['DELETE', '/api/connections/c-1', undefined])
  })
})
