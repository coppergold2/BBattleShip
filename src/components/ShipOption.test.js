/* Ship graphics have no semantic selectors; these tests verify their rendered classes. */
/* eslint-disable testing-library/no-container, testing-library/no-node-access */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ShipOptions from './ShipOption';

test('removes the empty ship-options area after every ship is placed', () => {
  const { container } = render(
    <ShipOptions
      isFlipped={false}
      activeShip={null}
      placedShips={['carrier', 'battleship', 'cruiser', 'submarine', 'destroyer']}
      handleShipOptionClick={jest.fn()}
    />
  );

  expect(container.querySelector('.ship-options')).not.toBeInTheDocument();
});

test('keeps remaining ship options visible while ships are unplaced', () => {
  const { container } = render(
    <ShipOptions
      isFlipped={false}
      activeShip="destroyer"
      placedShips={['carrier', 'battleship', 'cruiser', 'submarine']}
      handleShipOptionClick={jest.fn()}
    />
  );

  expect(container.querySelector('.ship-options')).toBeInTheDocument();
  expect(container.querySelector('.ship-option.destroyer')).toBeInTheDocument();
});

test('ship options are named toggle buttons that can be selected with the keyboard', async () => {
  const user = userEvent.setup();
  const handleShipOptionClick = jest.fn();
  const { rerender } = render(
    <ShipOptions isFlipped={false} activeShip={null} placedShips={[]}
      handleShipOptionClick={handleShipOptionClick} />
  );
  const carrier = screen.getByRole('button', { name: 'carrier, 5 cells' });
  await user.tab();
  expect(carrier).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(handleShipOptionClick).toHaveBeenCalledWith('carrier');
  rerender(<ShipOptions isFlipped={false} activeShip="carrier" placedShips={[]}
    handleShipOptionClick={handleShipOptionClick} />);
  expect(carrier).toHaveAttribute('aria-pressed', 'true');
  await user.keyboard(' ');
  expect(handleShipOptionClick).toHaveBeenCalledTimes(2);
});
