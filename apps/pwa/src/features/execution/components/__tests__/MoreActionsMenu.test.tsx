import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MoreActionsMenu } from '../MoreActionsMenu';

describe('MoreActionsMenu', () => {
  it('is collapsed by default and reveals its items when the trigger is clicked', async () => {
    const user = userEvent.setup();
    render(
      <MoreActionsMenu label="INS-1" triggerTestId="more">
        {() => (
          <button type="button" role="menuitem">
            Do thing
          </button>
        )}
      </MoreActionsMenu>,
    );

    expect(screen.queryByRole('menu')).toBeNull();
    const trigger = screen.getByTestId('more');
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);

    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: 'Do thing' })).toBeInTheDocument();
  });

  it('labels the trigger and menu with the provided label and sets the tour anchor', async () => {
    const user = userEvent.setup();
    render(
      <MoreActionsMenu label="INS-9" triggerTestId="more" triggerTourId="today-more-actions">
        {() => <button type="button" role="menuitem">Item</button>}
      </MoreActionsMenu>,
    );

    const trigger = screen.getByTestId('more');
    expect(trigger).toHaveAttribute('aria-label', 'More actions for INS-9');
    expect(trigger).toHaveAttribute('data-tour', 'today-more-actions');

    await user.click(trigger);
    expect(screen.getByRole('menu')).toHaveAttribute('aria-label', 'Actions for INS-9');
  });

  it('closes on Escape', async () => {
    const user = userEvent.setup();
    render(
      <MoreActionsMenu label="INS-1" triggerTestId="more">
        {() => <button type="button" role="menuitem">Item</button>}
      </MoreActionsMenu>,
    );

    await user.click(screen.getByTestId('more'));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes on a pointer-down outside the menu', async () => {
    const user = userEvent.setup();
    render(
      <div>
        <button type="button" data-testid="outside">
          outside
        </button>
        <MoreActionsMenu label="INS-1" triggerTestId="more">
          {() => <button type="button" role="menuitem">Item</button>}
        </MoreActionsMenu>
      </div>,
    );

    await user.click(screen.getByTestId('more'));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    await user.click(screen.getByTestId('outside'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('gives its children a close() that collapses the menu', async () => {
    const user = userEvent.setup();
    render(
      <MoreActionsMenu label="INS-1" triggerTestId="more">
        {(close) => (
          <button type="button" role="menuitem" onClick={close}>
            Close me
          </button>
        )}
      </MoreActionsMenu>,
    );

    await user.click(screen.getByTestId('more'));
    await user.click(screen.getByRole('menuitem', { name: 'Close me' }));

    expect(screen.queryByRole('menu')).toBeNull();
  });
});
