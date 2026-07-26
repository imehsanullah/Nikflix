function getActiveNetflixPlayer() {
    const videoPlayer =
        window.netflix?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer;
    const sessionIds = videoPlayer?.getAllPlayerSessionIds?.() || [];
    if (!sessionIds.length) return null;

    return videoPlayer.getVideoPlayerBySessionId(sessionIds[0]) || null;
}

window.addEventListener("GetSubtitleTracksList", () => {
    const player = getActiveNetflixPlayer();
    if (!player?.getTextTrackList) return;

    const subtitleTracks = player.getTextTrackList();
    window.postMessage({
        type: "FROM_SUBSTITLECHANGE_SCRIPT",
        substitleTracks: subtitleTracks,
    }, "*");
});

window.addEventListener("netflixSubtitleChange", (e) => {
    try {
        const player = getActiveNetflixPlayer();
        const subtitleTracks = player?.getTextTrackList?.();
        const subtitleTrack = subtitleTracks?.[Number(e.detail)];
        if (!subtitleTrack) return;

        player.setTextTrack(subtitleTrack);
    } catch (err) {
        console.error("[Netflix Ext] subtitle change failed", err);
    }
});
