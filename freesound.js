// The credit for a sound that is in the public domain, on Freesound.
export const freesound = (name, title, by, id) => ({ title, by, license: 'CC0-1.0', source: `https://freesound.org/s/${id}/`, files: [`sfx/${name}.mp3`] })
