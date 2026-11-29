// Turns blockchain errors into sentences people can understand.
// The names match the `error ...` lines in FairTicket.sol.
import { BaseError, ContractFunctionRevertedError, InsufficientFundsError, UserRejectedRequestError } from "viem";

const MESSAGES: Record<string, string> = {
  NotApprovedOrganizer: "This wallet isn't an approved organizer.",
  NotEventOrganizer: "Only this event's organizer can do that.",
  InvalidEventDetails: "Check the event details: it needs a name, a future date and at least 1 ticket.",
  EventNotFound: "This event doesn't exist.",
  EventAlreadyStarted: "The event has already started.",
  EventNotStarted: "The event hasn't started yet.",
  EventIsCancelled: "This event was cancelled.",
  EventNotCancelled: "Refunds are only possible for cancelled events.",
  FundsAlreadyReleased: "The money for this event was already released.",
  TicketExpired: "This ticket has expired.",
  SoldOut: "Sold out.",
  WalletLimitReached: "You've reached the ticket limit per person for this event.",
  WrongPayment: "The price changed. Refresh the page and try again.",
  NotTicketOwner: "You don't own this ticket.",
  TicketAlreadyUsed: "This ticket was already used.",
  InvalidPrice: "Enter a price above zero.",
  PriceAboveCap: "That's above the resale limit (110% of face value, and never more than 0.001 ETH).",
  PriceAboveMax: "A ticket can cost at most 0.001 ETH.",
  ResaleClosed: "Resale is closed. It closes 1 hour before the event.",
  NotListed: "This ticket isn't for sale anymore.",
  CannotBuyOwnTicket: "You can't buy your own ticket.",
  NotGateStaff: "This wallet isn't gate staff for this ticket's event.",
  QrCodeExpired: "The QR code has expired.",
  NotSignedByOwner: "The QR code wasn't signed by the ticket's owner.",
  TransfersDisabled: "Tickets can only change hands through the resale market.",
  NothingToWithdraw: "There's nothing to withdraw.",
  WithdrawFailed: "The withdrawal failed.",
  OwnableUnauthorizedAccount: "Only the platform can do that.",
  ERC721NonexistentToken: "This ticket doesn't exist.",
};

/** The contract error name (e.g. "QrCodeExpired"), if the error came from the contract. */
export function revertName(error: unknown): string | undefined {
  if (!(error instanceof BaseError)) return undefined;
  const revert = error.walk((e) => e instanceof ContractFunctionRevertedError);
  if (revert instanceof ContractFunctionRevertedError) return revert.data?.errorName ?? revert.reason;
  return undefined;
}

export function friendlyError(error: unknown): string {
  const name = revertName(error);
  if (name) return MESSAGES[name] ?? name;
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) return "You cancelled the request in your wallet.";
    if (error.walk((e) => e instanceof InsufficientFundsError)) return "Not enough ETH in this wallet.";
    return error.shortMessage;
  }
  return error instanceof Error ? error.message : String(error);
}
