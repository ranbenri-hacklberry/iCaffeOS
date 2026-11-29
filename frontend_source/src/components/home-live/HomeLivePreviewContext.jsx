import React, { createContext, useContext } from 'react';

const HomeLivePreviewContext = createContext({
    isLivePreview: false,
    paused: false,
    station: null,
});

export function HomeLivePreviewProvider({ isLivePreview = true, paused = false, station = null, children }) {
    return (
        <HomeLivePreviewContext.Provider value={{ isLivePreview, paused, station }}>
            {children}
        </HomeLivePreviewContext.Provider>
    );
}

export function useHomeLivePreview() {
    return useContext(HomeLivePreviewContext);
}
