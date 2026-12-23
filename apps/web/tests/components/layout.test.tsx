import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Breadcrumbs, PublicPage } from '@/components/layout'
import { Status } from '@/components/status'

const root = document.documentElement
const computerUses = (dark: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: dark }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete root.dataset.theme
  document.cookie = 'theme=; path=/; max-age=0'
})

describe('light and dark button', () => {
  it.each([
    [true, 'light', 'dark'],
    [false, 'dark', 'light'],
  ])('starts from the computer setting (dark: %s), then switches and remembers', (dark, first, second) => {
    computerUses(dark)
    render(<PublicPage>Hello</PublicPage>)
    const button = screen.getByRole('button', { name: 'Switch between light and dark' })
    fireEvent.click(button)
    expect([root.dataset.theme, document.cookie]).toEqual([first, `theme=${first}`])
    fireEvent.click(button)
    expect([root.dataset.theme, document.cookie]).toEqual([second, `theme=${second}`])
  })
})

describe('page parts', () => {
  it('always show our own name in the top bar', () => {
    render(<PublicPage>Hello</PublicPage>)
    expect(screen.getByRole('banner').textContent).toContain('WhatBroke')
  })

  it('link every breadcrumb except the current page', () => {
    render(<Breadcrumbs items={[{ text: 'Connections', href: '/connections' }, { text: 'Production' }]} />)
    expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(['Connections'])
    expect(screen.getByText('Production').getAttribute('aria-current')).toBe('page')
  })

  it('show a status with an icon and a word', () => {
    const { container } = render(<Status value="offline" />)
    expect(container.textContent).toBe('Offline')
    expect(container.querySelector('svg')).toBeTruthy()
  })
})
