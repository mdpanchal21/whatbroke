import Link from 'next/link'
import type { ReactNode } from 'react'
import { ThemeButton } from './theme-button'

// The building blocks of every page. docs/THEME.md says when to use which.

/** The dark bar on every page. `children` go on the right, before the theme button. */
export const TopBar = ({ children }: { children?: ReactNode }) => (
  <header className="top-bar">
    <Link className="brand" href="/">
      WhatBroke
    </Link>
    {children}
    <ThemeButton />
  </header>
)

/** A page for visitors: one small box in the middle. */
export const PublicPage = ({ children }: { children: ReactNode }) => (
  <>
    <TopBar />
    <main className="narrow">
      <div className="container">
        <div className="container-body">{children}</div>
      </div>
    </main>
  </>
)

/** Where you are. The last item is the current page and has no link. */
export const Breadcrumbs = ({ items }: { items: { text: string; href?: string }[] }) => (
  <nav className="breadcrumbs" aria-label="Breadcrumbs">
    <ol>
      {items.map(({ text, href }) => (
        <li key={href ?? text}>{href ? <Link href={href}>{text}</Link> : <span aria-current="page">{text}</span>}</li>
      ))}
    </ol>
  </nav>
)

export const PageHeader = (props: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) => (
  <div className="page-header">
    <div>
      <h1>{props.title}</h1>
      {props.description && <p>{props.description}</p>}
    </div>
    {props.actions}
  </div>
)

/** The white box around content. Use `table` when the content is a table, so it reaches the edges. */
export const Container = (props: { title: string; count?: number; table?: boolean; children: ReactNode }) => (
  <section className="container">
    <div className="container-header">
      <h2>
        {props.title} {props.count !== undefined && <span className="count">({props.count})</span>}
      </h2>
    </div>
    <div className={props.table ? 'table-scroll' : 'container-body'}>{props.children}</div>
  </section>
)
