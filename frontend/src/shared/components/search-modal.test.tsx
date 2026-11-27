/**
 * Global search as used by the native Explore hub and app bar: the entered
 * query is carried in, each result type opens its existing route, and closing
 * then reopening doesn't keep an unintended query.
 */
import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';

const get = vi.fn();
vi.mock('@/lib/api', () => ({ default: { get: (u: string, c?: unknown) => get(u, c) } }));

import { SearchModal } from './search-modal';

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname}</p>;
}
function Harness({ initialQuery }: { initialQuery?: string }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button onClick={() => setOpen(true)}>reopen</button>
      <SearchModal open={open} onClose={() => setOpen(false)} initialQuery={initialQuery} />
      <Where />
    </>
  );
}
const renderAt = (ui: React.ReactElement) =>
  render(
    <MemoryRouter initialEntries={['/app/explore']}>
      <Routes>
        <Route path="*" element={ui} />
      </Routes>
    </MemoryRouter>,
  );

const results = [
  { type: 'babalawo', id: 'b1', name: 'Bàbá Fálànà' },
  { type: 'temple', id: 't1', slug: 'ile-orunmila', name: 'Ilé Ọ̀rúnmìlà' },
  { type: 'product', id: 'p1', name: 'Ọ̀pẹ̀lẹ̀ chain' },
  { type: 'course', id: 'k1', title: 'Foundations of Ifá' },
];

describe('SearchModal (Explore / app bar)', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue({ data: { results } });
  });

  it('opens with the query typed in Explore and searches for it', async () => {
    renderAt(<Harness initialQuery="ifa" />);
    expect(screen.getByPlaceholderText(/Search babalawos/)).toHaveValue('ifa');
    await waitFor(() => expect(get).toHaveBeenCalledWith('/search', expect.objectContaining({ params: expect.objectContaining({ q: 'ifa' }) })));
  });

  it.each([
    ['Bàbá Fálànà', '/profile/b1'],
    ['Ilé Ọ̀rúnmìlà', '/temples/ile-orunmila'],
    ['Ọ̀pẹ̀lẹ̀ chain', '/marketplace/p1'],
    ['Foundations of Ifá', '/academy/course/k1'],
  ])('selecting "%s" opens %s', async (label, path) => {
    renderAt(<Harness initialQuery="ifa" />);
    fireEvent.click(await screen.findByText(label));
    expect(screen.getByTestId('where')).toHaveTextContent(path);
  });

  it('the app-bar entry (no initial query) opens empty, and reopening does not keep the previous query', async () => {
    renderAt(<Harness />);
    const input = screen.getByPlaceholderText(/Search babalawos/);
    expect(input).toHaveValue('');
    fireEvent.change(input, { target: { value: 'ọṣun' } });
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Close search' })); });
    fireEvent.click(screen.getByText('reopen'));
    expect(screen.getByPlaceholderText(/Search babalawos/)).toHaveValue('');
  });
});
