import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createFeedbackStore, type FeedbackStore } from './feedback-store';
import { StatusLayer } from './StatusLayer';

const FeedbackContext = createContext<FeedbackStore | null>(null);

/** One status layer for the whole app (T2.8.1): the start screen and the book share it. */
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createFeedbackStore);
  useEffect(() => () => store.dispose(), [store]);
  return (
    <FeedbackContext.Provider value={store}>
      {children}
      <StatusLayer store={store} />
    </FeedbackContext.Provider>
  );
}

export function useFeedback(): FeedbackStore {
  const store = useContext(FeedbackContext);
  if (!store) throw new Error('useFeedback() needs <FeedbackProvider> above it');
  return store;
}
