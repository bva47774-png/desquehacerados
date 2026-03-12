/**
 * Estado centralizado de la app
 */
export const state = {
    mode: 'login',
    user: null,
    map: null,
    markers: [],
    posts: [],
    postsChannel: null,
    unsubscribeChat: null,
    chatPostId: null,
    chatMessages: [],
    filter: 'all',
    urgentOnly: false,
    searchQuery: '',
    participation: new Set(),
    participantsByPost: {},
    participantsChannel: null,
    knownPostIds: new Set(),
    vibePoints: 0,
    checkIns: new Set(),
    profileAvatarUrl: '',
    xp: 0,
    level: 1,
    badges: [],
    stories: [],
    location: { lat: 29.089, lng: -110.961 }
};

export const getState = (k) => (k ? state[k] : { ...state });
export const setState = (partial) => { Object.assign(state, partial); };
