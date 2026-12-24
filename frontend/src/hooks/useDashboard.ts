import {useEffect, useState} from 'react';

/** Loads one dashboard payload, and again when `key` changes (for example another temple). */
export function useDashboard<T>(load: (signal: AbortSignal) => Promise<T>, key = '') {
    const [state, setState] = useState<{ key: string; data?: T; error?: string }>({key});

    useEffect(() => {
        const controller = new AbortController();
        load(controller.signal)
            .then(data => setState({key, data}))
            .catch((error: Error) => {
                if (!controller.signal.aborted) setState({key, error: error.message});
            });
        return () => controller.abort();
        // `load` is recreated on every render; `key` is what says the request changed.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);

    /* Never show one temple's numbers under another temple's name while the next answer loads. */
    const current = state.key === key ? state : {key};
    return {data: current.data, error: current.error, loading: !current.data && !current.error};
}
