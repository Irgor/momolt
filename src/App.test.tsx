import { render, screen } from '@testing-library/react'
import App from './App'

describe('App bootstrap', () => {
  it('renders the project heading', () => {
    render(<App />)
    expect(screen.getByLabelText(/momolt app shell/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/map viewport/i)).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /go online/i }),
    ).toBeInTheDocument()
  })
})
