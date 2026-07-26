function getActiveNetflixPlayer() {
    const videoPlayer =
        window.netflix?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer;
    const sessionIds = videoPlayer?.getAllPlayerSessionIds?.() || [];
    if (!sessionIds.length) return null;

    return videoPlayer.getVideoPlayerBySessionId(sessionIds[0]) || null;
}

window.addEventListener("GetAudioTracksList", () => {
    const player = getActiveNetflixPlayer();
    if (!player?.getAudioTrackList) return;

    const audioTracks = player.getAudioTrackList();
    window.postMessage({
        type: "FROM_AUDIOCHANGE_SCRIPT",
        audioTracks,
    }, "*");
});

window.addEventListener("netflixAudioChange", (e) => {
    try {
        const player = getActiveNetflixPlayer();
        const audioTracks = player?.getAudioTrackList?.();
        const audioTrack = audioTracks?.[Number(e.detail)];
        if (!audioTrack) return;

        player.setAudioTrack(audioTrack);
    } catch (err) {
        console.error("[Netflix Ext] audio change failed", err);
    }
});
