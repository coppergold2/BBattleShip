import React from 'react';

const ReconnectBanner = ({
  reconnectMinimized,
  reconnectFinished,
  reconnectInAnotherTab,
  connectionStatus,
  onReconnect,
  onToggle,
}) => (
  <section
    id="reconnect-banner"
    className={`reconnect-banner${reconnectMinimized ? " reconnect-banner-minimized" : ""}`}
    aria-labelledby={reconnectMinimized ? undefined : "reconnect-banner-title"}
    aria-label={reconnectMinimized ? "Reconnect banner minimized" : undefined}
  >
    <div id="reconnect-banner-content" className="reconnect-banner-content" hidden={reconnectMinimized}>
      <div className="reconnect-banner-copy">
        <p className="reconnect-banner-label">
          {reconnectFinished
            ? reconnectInAnotherTab ? "Completed game in another tab" : "Completed game"
            : reconnectInAnotherTab ? "Game active in another tab" : "Game disconnected"}
        </p>
        <h2 id="reconnect-banner-title">
          {reconnectFinished
            ? reconnectInAnotherTab
              ? "Your completed game is open in another tab"
              : "Your completed game is ready to view"
            : reconnectInAnotherTab ? "Your game is open in another tab" : "Your game is ready to resume"}
        </h2>
        <p id="reconnect-banner-description" className="reconnect-banner-description" role="status">
          {reconnectFinished
            ? reconnectInAnotherTab
              ? "View the completed game here. The other tab will be disconnected."
              : "Reconnect to review the completed game. This option is available for five minutes after disconnection."
            : reconnectInAnotherTab
              ? "Reconnect here to move the game to this tab. The other tab will be disconnected."
              : "Reconnect to continue your current game. This option is available for five minutes after disconnection."}
        </p>
      </div>
      <button
        type="button"
        className="reconnect-button"
        aria-describedby="reconnect-banner-description"
        onClick={onReconnect}
        disabled={connectionStatus !== 'connected'}
      >
        {reconnectFinished
          ? reconnectInAnotherTab ? "View completed game here" : "View completed game"
          : reconnectInAnotherTab ? "Reconnect in this tab" : "Reconnect to game"}
      </button>
    </div>
    {reconnectMinimized && (
      <span className="reconnect-banner-minimized-label">
        {reconnectFinished
          ? reconnectInAnotherTab ? "Completed game in another tab" : "Completed game"
          : reconnectInAnotherTab ? "Game active in another tab" : "Game disconnected"}
      </span>
    )}
    <button
      type="button"
      className="reconnect-banner-toggle"
      aria-expanded={!reconnectMinimized}
      aria-controls="reconnect-banner-content"
      onClick={onToggle}
    >
      {reconnectMinimized ? "Show reconnect options" : "Minimize"}
    </button>
  </section>
);

export default ReconnectBanner;
