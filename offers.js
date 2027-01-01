import { FREE_POSITIONS } from './shop.js'

// Whether another trip may begin, after so many positions were explored.
export const maySetOut = ({ positions, hasFullGame }) => hasFullGame || positions < FREE_POSITIONS
