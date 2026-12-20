import React, { useEffect, useRef } from 'react';

const HomeConfirmationDialog = ({
  homeConfirmation,
  isGuest,
  setHomeConfirmation,
  pendingGameStart,
  setPendingGameStart,
  confirmAbandonAndStart,
  confirmSinglePlayerRestart,
  confirmClaimWin,
  confirmHomeReturn,
}) => {
  const homeDialogRef = useRef(null);
  const cancelHomeRef = useRef(null);

  useEffect(() => {
    const dialog = homeDialogRef.current;
    if (homeConfirmation === null || dialog === null) return;

    dialog.showModal();
    cancelHomeRef.current?.focus();

    const handleDialogCancel = (event) => {
      event.preventDefault();
      setHomeConfirmation(null);
      if (homeConfirmation === 'abandonStart') {
        setPendingGameStart(null);
      }
    };

    dialog.addEventListener('cancel', handleDialogCancel);
    return () => {
      dialog.removeEventListener('cancel', handleDialogCancel);
      if (dialog.open) dialog.close();
    };
  }, [homeConfirmation, setHomeConfirmation, setPendingGameStart]);

  return homeConfirmation !== null ? (
    <dialog
      ref={homeDialogRef}
      className="home-confirmation-dialog"
      aria-labelledby="home-confirmation-title"
      aria-describedby="home-confirmation-description"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          setHomeConfirmation(null);
          if (homeConfirmation === 'abandonStart') {
            setPendingGameStart(null);
          }
        }
      }}
    >
      <div className="home-confirmation-content">
        <div className="home-confirmation-mark" aria-hidden="true">!</div>
        <div>
          <p className="home-confirmation-kicker">
            {homeConfirmation === 'abandonStart'
              ? 'Previous game'
              : homeConfirmation === 'active' || homeConfirmation === 'restart'
              ? 'Active match'
              : homeConfirmation === 'replay'
                ? 'Match complete'
                : 'Game session'}
          </p>
          <h2 id="home-confirmation-title">
            {homeConfirmation === 'abandonStart'
              ? 'Abandon your previous game?'
              : homeConfirmation === 'active'
              ? 'Leave this match?'
              : homeConfirmation === 'claimWin'
                ? 'Claim the win and leave?'
              : homeConfirmation === 'restart'
                ? 'Restart this game?'
                : homeConfirmation === 'replay'
                  ? 'Play another round?'
                  : 'Return to Home?'}
          </h2>
          <p id="home-confirmation-description" className="home-confirmation-description">
            {homeConfirmation === 'abandonStart'
              ? pendingGameStart?.activeElsewhere
                ? 'Your game is still active in another tab. Starting a new game will end that match, may award your opponent a win, and disconnect the other tab.'
                : pendingGameStart?.inProgress
                  ? 'You have an unfinished match. Starting a new game will abandon it and record a forfeit or loss.'
                  : 'You have an existing game session. Starting a new game will discard this setup. No match result is recorded until a game starts.'
              : homeConfirmation === 'active'
              ? 'Leaving now will count as a loss. Your current board and progress will be discarded.'
              : homeConfirmation === 'claimWin'
                ? 'Your opponent is disconnected. Returning Home now will record a win for you.'
              : homeConfirmation === 'restart'
                ? isGuest
                  ? 'Restarting forfeits this round. Guest results are not saved. Your ship layout will stay in place for the new round.'
                  : 'Restarting will count as a loss. Your ship layout will stay in place for the new round.'
                : homeConfirmation === 'replay'
                  ? isGuest
                    ? 'Guest results are not saved. Ready to start a fresh round?'
                    : 'Your completed result is saved. Ready to start a fresh round?'
                  : 'Leaving will discard this game session'}
          </p>
        </div>
      </div>
      <div className="home-confirmation-actions">
        {homeConfirmation === 'abandonStart' ? (
          <>
            <button
              ref={cancelHomeRef}
              className="home-confirmation-stay"
              onClick={() => {
                setHomeConfirmation(null);
                setPendingGameStart(null);
              }}
            >
              Keep previous game
            </button>
            <button className="home-confirmation-leave" onClick={confirmAbandonAndStart}>
              Abandon &amp; start {pendingGameStart?.mode === 'multiplayer' ? 'two-player' : 'single-player'}
            </button>
          </>
        ) : homeConfirmation === 'replay' ? (
          <>
            <button
              ref={cancelHomeRef}
              className="home-confirmation-stay"
              onClick={() => setHomeConfirmation(null)}
            >
              Not now
            </button>
            <button className="home-confirmation-leave" onClick={confirmSinglePlayerRestart}>
              Play again
            </button>
          </>
        ) : homeConfirmation === 'claimWin' ? (
          <>
            <button
              ref={cancelHomeRef}
              className="home-confirmation-stay"
              onClick={() => setHomeConfirmation(null)}
            >
              Stay in game
            </button>
            <button className="home-confirmation-leave" onClick={confirmClaimWin}>
              Claim win &amp; return Home
            </button>
          </>
        ) : homeConfirmation === 'restart' ? (
          <>
            <button
              ref={cancelHomeRef}
              className="home-confirmation-stay"
              onClick={() => setHomeConfirmation(null)}
            >
              Keep playing
            </button>
            <button className="home-confirmation-leave" onClick={confirmSinglePlayerRestart}>
              Restart game
            </button>
          </>
        ) : (
          <>
            <button
              ref={cancelHomeRef}
              className="home-confirmation-stay"
              onClick={() => setHomeConfirmation(null)}
            >
              Stay in game
            </button>
            <button className="home-confirmation-leave" onClick={confirmHomeReturn}>
              Return Home
            </button>
          </>
        )}
      </div>
    </dialog>
  ) : null;
};

export default HomeConfirmationDialog;
