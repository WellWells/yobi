import { Ellipsis, Pin, PinOff, Trash } from 'lucide-react';
import type { SwipeAction } from '../hooks/useRowSwipe';

export interface TrailingSwipeLabels {
  more: string;
  delete: string;
}

export interface LeadingSwipeLabels {
  pin: string;
  unpin: string;
}

export type ConversationSwipeLabels = TrailingSwipeLabels & LeadingSwipeLabels;

interface TrailingSwipeHandlers {
  onMore: () => void;
  onDelete: () => void;
}

interface LeadingSwipeState {
  onTogglePin: () => void;
  pinned: boolean;
}

export function conversationTrailingActions(labels: TrailingSwipeLabels, handlers: TrailingSwipeHandlers): SwipeAction[] {
  return [
    { id: 'more', label: labels.more, icon: Ellipsis, tone: 'neutral', onTrigger: handlers.onMore },
    { id: 'delete', label: labels.delete, icon: Trash, tone: 'destructive', onTrigger: handlers.onDelete, fullSwipe: true },
  ];
}

export function conversationLeadingActions(labels: LeadingSwipeLabels, state: LeadingSwipeState): SwipeAction[] {
  return [{
    id: 'pin',
    label: state.pinned ? labels.unpin : labels.pin,
    icon: state.pinned ? PinOff : Pin,
    tone: 'accent',
    onTrigger: state.onTogglePin,
    fullSwipe: true,
  }];
}

export function flowTrailingActions(labels: TrailingSwipeLabels, handlers: TrailingSwipeHandlers): SwipeAction[] {
  return [
    { id: 'more', label: labels.more, icon: Ellipsis, tone: 'neutral', onTrigger: handlers.onMore },
    { id: 'delete', label: labels.delete, icon: Trash, tone: 'destructive', onTrigger: handlers.onDelete },
  ];
}
