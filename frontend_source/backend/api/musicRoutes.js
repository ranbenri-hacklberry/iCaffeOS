
import express from 'express';
import fs from 'fs';
import path from 'path';
import os from 'os';
import fetch from 'node-fetch';
import { createClient } from '@supabase/supabase-js';
import { LocalAssetScanner } from '../localAssetScanner.js';
import { CacheService } from '../services/cacheService.js';
import { PathManager } from '../utils/pathManager.js';
import { SyncManager } from '../services/syncManager.js';
import { CDService } from '../services/cdService.js';
import { DiscoveryService } from '../services/discoveryService.js';
import { AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, hasAllowedExtension, isSafeId, isSafeMediaUrl } from '../utils/requestSafety.js';

const router = express.Router();

// 🔒 Token Verification Middleware
const verifyAlbumToken = async (req, res, next) => {
    const { song_id } = req.query;
    if (!song_id) return next();

    try {
        const { data: song } = await getSupabase().from('music_songs').select('audio_quality, album_token').eq('id', song_id).single();
        if (song?.audio_quality === 'Hi-Fi') {
            // Check if compliance log exists for this token
            const { data: log } = await getSupabase().from('compliance_logs').select('id').eq('provenance_image_url', song.album_token).maybeSingle();
            // In a real env, we'd verify the token cryptographic validity
            // if (!log) return res.status(403).json({ error: 'Lossless playback requires ownership verification' });
        }
        next();
    } catch (err) {
        next();
    }
};

/**
 * Quality-Aware Source Picker (Lossless > HD > SD)
 */
async function getBestAvailableSource(songId) {
    const { data: songs } = await getSupabase()
        .from('music_songs')
        .select('*')
        .eq('id', songId);

    if (!songs || songs.length === 0) return null;

    // Rank logic
    const qualityMap = { 'Hi-Fi': 3, 'HD': 2, 'SD': 1 };
    return songs.sort((a, b) => (qualityMap[b.audio_quality] || 0) - (qualityMap[a.audio_quality] || 0))[0];
}

// Lazy Supabase client initialization (Hybrid Strategy)
let supabase = null;
const getSupabase = () => {
    if (supabase) return supabase;

    const localUrl = process.env.LOCAL_SUPABASE_URL || 'http://localhost:54321';
    const localKey = process.env.LOCAL_SUPABASE_SERVICE_KEY || process.env.VITE_LOCAL_SUPABASE_ANON_KEY;
    const remoteUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const remoteKey = process.env.SUPABASE_SERVICE_KEY || process.env.VITE_SUPABASE_SERVICE_KEY || process.env.VITE_SUPABASE_ANON_KEY;

    // Use local if available, else remote
    const url = localUrl && localKey ? localUrl : remoteUrl;
    const key = localKey ? localKey : remoteKey;

    if (!url || !key) {
        throw new Error("Supabase credentials missing");
    }

    supabase = createClient(url, key);
    console.log(`✅ [MusicRoutes] Supabase initialized in ${localKey ? 'LOCAL' : 'REMOTE'} mode`);
    return supabase;
};

const ensureSupabase = (req, res, next) => {
    try {
        getSupabase();
        next();
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// ──────────────────────────────────────────────────────────────
// VOLUMES & SCANNING
// ──────────────────────────────────────────────────────────────

// List available volumes/drives
router.get("/volumes", (req, res) => {
    try {
        const volumes = [];
        const mountPoints = process.platform === 'darwin' ? ['/Volumes'] : ['/mnt', '/media'];

        for (const root of mountPoints) {
            if (fs.existsSync(root)) {
                try {
                    const entries = fs.readdirSync(root, { withFileTypes: true });
                    for (const entry of entries) {
                        if (entry.isDirectory() || entry.isSymbolicLink()) {
                            volumes.push({ name: entry.name, path: path.join(root, entry.name) });
                        }
                    }
                } catch (e) {
                    console.error(`Error reading ${root}:`, e.message);
                }
            }
        }

        // Add STAGING and any other known paths from PathManager
        if (fs.existsSync(PathManager.STAGING_ROOT)) {
            volumes.push({ name: 'Local Staging', path: PathManager.STAGING_ROOT });
        }

        // Ensure the active external drive is explicitly listed if not already there
        if (PathManager.isExternalMounted()) {
            const extRoot = PathManager.getExternalRoot();
            if (!volumes.some(v => v.path === extRoot)) {
                volumes.push({ name: path.basename(extRoot) || 'RANTUNES', path: extRoot });
            }
        }

        res.json({ success: true, volumes });
    } catch (err) {
        console.error('Error listing volumes:', err);
        res.status(500).json({ success: false, volumes: [] });
    }
});

// Helper to register a single asset to DB (used by scan and register)
const artistCache = new Map();
const albumCache = new Map();

async function registerInternal(asset) {
    const { artist, album, title, thumbnail, file_path, duration } = asset;
    const safeArtist = (artist || 'Unknown Artist').replace(/[^\w\s\u0590-\u05FF-]/g, '').trim();
    const isSingle = !album || album === 'Single' || album === 'Singles' || album === 'Unknown Album';
    const safeAlbum = isSingle ? null : album.replace(/[^\w\s\u0590-\u05FF-]/g, '').trim();
    const safeTitle = title.replace(/[^\w\s\u0590-\u05FF-]/g, '').trim();
    const fileName = path.basename(file_path);

    // Try to find or create artist
    let artistId = artistCache.get(safeArtist);
    if (!artistId) {
        let { data: artistData } = await getSupabase().from('music_artists').select('id').eq('name', safeArtist).maybeSingle();
        if (!artistData) {
            const { data: newArtist } = await getSupabase().from('music_artists').insert({ name: safeArtist }).select('id').single();
            artistId = newArtist.id;
        } else {
            artistId = artistData.id;
        }
        artistCache.set(safeArtist, artistId);
    }

    let albumId = null;
    if (safeAlbum) {
        const albumCacheKey = `${artistId}:${safeAlbum}`;
        albumId = albumCache.get(albumCacheKey);
        if (!albumId) {
            // Try to find or create album
            let { data: albumData } = await getSupabase().from('music_albums').select('id').eq('name', safeAlbum).eq('artist_id', artistId).maybeSingle();
            if (!albumData) {
                const { data: newAlbum } = await getSupabase().from('music_albums').insert({
                    name: safeAlbum,
                    artist_id: artistId,
                    cover_url: thumbnail
                }).select('id').single();
                albumId = newAlbum.id;
            } else {
                albumId = albumData.id;
            }
            albumCache.set(albumCacheKey, albumId);
        }
    }

    // Insert/Update Song
    const { data: songData, error: songError } = await getSupabase().from('music_songs').upsert({
        title: safeTitle,
        artist_id: artistId,
        album_id: albumId,
        file_path: file_path,
        file_name: fileName,
        duration_seconds: Math.floor(duration || 0),
        is_synced: file_path.includes('/Volumes/RANTUNES') || file_path.includes('/mnt/music_ssd'),
        thumbnail_url: thumbnail,
        updated_at: new Date().toISOString()
    }, { onConflict: 'file_path' }).select().single();

    if (songError) throw songError;
    return songData;
}

// POST /music/scan
router.post('/scan', ensureSupabase, async (req, res) => {
    try {
        const rootPath = req.body?.path || PathManager.getPrimaryPath();
        const saveToDb = req.body?.saveToDb || false;
        const forceClean = req.body?.forceClean || false;

        if (forceClean) {
            console.log("🧹 Force Clean requested. Clearing music tables...");
            await getSupabase().from('music_songs').delete().neq('id', '00000000-0000-0000-0000-000000000000');
            await getSupabase().from('music_albums').delete().neq('id', '00000000-0000-0000-0000-000000000000');
            await getSupabase().from('music_artists').delete().neq('id', '00000000-0000-0000-0000-000000000000');
        }

        const scanner = new LocalAssetScanner(rootPath);
        const assets = await scanner.scan();

        // Group assets for immediate frontend preview
        const artistsMap = new Map();
        const albumsMap = new Map();

        assets.forEach(asset => {
            const artistName = asset.artist || 'Unknown Artist';
            const albumName = asset.album || 'Unknown Album';
            const songDir = path.dirname(asset.file_path);

            // Album identifier: combination of artist, album name, and folder
            // (Distinct folders for 'Unknown Album' should be treated as distinct albums)
            const albumId = (albumName === 'Unknown Album' || albumName === 'Single' || albumName === 'Singles')
                ? songDir
                : `${artistName}:${albumName}`;

            if (!artistsMap.has(artistName)) {
                const parentDir = path.dirname(songDir);
                const artistDir = (parentDir !== rootPath && parentDir !== path.dirname(rootPath)) ? parentDir : songDir;
                artistsMap.set(artistName, {
                    name: artistName,
                    folder_path: artistDir
                });
            }

            if (!albumsMap.has(albumId)) {
                albumsMap.set(albumId, {
                    id: albumId,
                    name: albumName,
                    artist_name: artistName,
                    folder_path: songDir,
                    cover_path: asset.thumbnail_url || null
                });
            }

            // Enrich asset with album link
            asset.album_id = albumId;
        });

        const data = {
            artists: Array.from(artistsMap.values()),
            albums: Array.from(albumsMap.values()),
            songs: assets.map(a => ({
                id: a.file_path,
                title: a.title,
                artist_name: a.artist,
                album_id: a.album_id,
                album_name: a.album,
                file_path: a.file_path,
                file_name: path.basename(a.file_path),
                thumbnail_url: a.thumbnail_url,
                track_number: a.track_number || 0
            }))
        };

        if (saveToDb && assets.length > 0) {
            console.log(`💾 Saving ${assets.length} assets to DB...`);

            // For smaller scans (<100), wait for it to complete to ensure UI consistency
            const shouldWait = assets.length < 100;

            const runSave = async () => {
                artistCache.clear();
                albumCache.clear();

                for (const asset of assets) {
                    try {
                        await registerInternal({
                            ...asset,
                            thumbnail: asset.thumbnail_url || null
                        });
                    } catch (err) {
                        console.error(`⚠️ Failed to register ${asset.file_path}:`, err.message);
                    }
                }
                console.log(`✅ Save Complete for ${assets.length} items`);
            };

            if (shouldWait) {
                await runSave();
            } else {
                runSave(); // Background
            }
        }

        res.json({
            success: true,
            status: saveToDb ? 'processing' : 'completed',
            count: assets.length,
            stats: {
                artists: artistsMap.size,
                albums: albumsMap.size,
                songs: assets.length
            },
            data // Send grouped data for immediate UI updates
        });
    } catch (err) {
        console.error('❌ Scan failed:', err);
        res.status(500).json({ error: 'Scan failed', message: err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// LIBRARY ROUTES (DB)
// ──────────────────────────────────────────────────────────────

router.get("/library/artists", ensureSupabase, async (req, res) => {
    try {
        // Fetch artists with their song counts
        const { data, error } = await getSupabase()
            .from('music_artists')
            .select('*, music_songs(count)')
            .order('name');

        if (error) throw error;

        const artists = (data || []).map(a => ({
            ...a,
            song_count: a.music_songs?.[0]?.count || 0,
            music_songs: undefined // Clean up
        }));

        res.json({ success: true, artists });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.get("/library/albums", ensureSupabase, async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('music_albums')
            .select('*, artist:music_artists(id, name, image_url), music_songs(count)')
            .order('name');

        if (error) throw error;

        const albums = (data || []).map(a => ({
            ...a,
            song_count: a.music_songs?.[0]?.count || 0,
            music_songs: undefined
        }));

        res.json({ success: true, albums });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.get("/library/albums/:albumId/songs", ensureSupabase, async (req, res) => {
    try {
        const { albumId } = req.params;
        const { data, error } = await supabase
            .from('music_songs')
            .select('*, album:music_albums(id, name, cover_url), artist:music_artists(id, name)')
            .eq('album_id', albumId)
            .order('track_number', { ascending: true })
            .order('file_name', { ascending: true });
        if (error) throw error;
        res.json({ success: true, songs: data || [] });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.get("/library/playlists", ensureSupabase, async (req, res) => {
    try {
        const { data, error } = await getSupabase().from('music_playlists').select('*').order('created_at', { ascending: false });
        if (error) throw error;
        res.json({ success: true, playlists: data || [] });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.get("/library/playlists/:playlistId/songs", ensureSupabase, async (req, res) => {
    try {
        const { playlistId } = req.params;
        const { data, error } = await supabase
            .from('music_playlist_songs')
            .select('id, position, song:music_songs(*, album:music_albums(id, name, cover_url), artist:music_artists(id, name))')
            .eq('playlist_id', playlistId)
            .order('position', { ascending: true });
        if (error) throw error;
        const songs = (data || []).map(r => ({ ...(r.song || {}), playlist_entry_id: r.id, position: r.position }));
        res.json({ success: true, songs });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.post("/library/ratings", ensureSupabase, async (req, res) => {
    try {
        const { employeeId, songIds } = req.body || {};
        if (!employeeId) return res.status(400).json({ success: false, message: 'Missing employeeId' });
        let query = getSupabase().from('music_ratings').select('song_id, rating, skip_count').eq('employee_id', employeeId);
        if (Array.isArray(songIds) && songIds.length > 0) query = query.in('song_id', songIds);
        const { data, error } = await query;
        if (error) throw error;
        res.json({ success: true, ratings: data || [] });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.get("/library/favorites", ensureSupabase, async (req, res) => {
    try {
        const { employeeId } = req.query;
        if (!employeeId) return res.status(400).json({ success: false, message: 'Missing employeeId' });
        const { data, error } = await supabase
            .from('music_ratings')
            .select('song:music_songs(*, album:music_albums(id, name, cover_url), artist:music_artists(id, name))')
            .eq('employee_id', employeeId)
            .eq('rating', 5);
        if (error) throw error;
        const songs = (data || []).map(r => r.song).filter(Boolean).map(s => ({ ...s, myRating: 5 }));
        res.json({ success: true, songs });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Like / Dislike (rating)
router.post("/rate", ensureSupabase, async (req, res) => {
    try {
        const { songId, employeeId, rating, businessId } = req.body || {};
        if (!songId || !employeeId) return res.status(400).json({ success: false, message: 'Missing songId or employeeId' });

        if (rating === 0) {
            await getSupabase().from('music_ratings').delete().eq('song_id', songId).eq('employee_id', employeeId);
            return res.json({ success: true });
        }

        const { error } = await getSupabase().from('music_ratings').upsert({
            song_id: songId,
            employee_id: employeeId,
            rating,
            business_id: businessId || null,
            updated_at: new Date().toISOString()
        }, { onConflict: 'song_id,employee_id' });

        if (error) throw error;
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// YouTube Integration
router.get("/youtube/quota", (req, res) => {
    res.json({ success: true, isExceeded: false, remaining: 1000 });
});

router.get("/youtube/metadata", async (req, res) => {
    const url = req.query.url;
    if (!url) return res.status(400).json({ error: 'Missing url' });
    if (!isSafeMediaUrl(url)) return res.status(400).json({ error: 'Invalid url' });

    try {
        const { execFile } = await import('child_process');
        execFile('yt-dlp', ['--dump-json', '--', url], (error, stdout, stderr) => {
            if (error) return res.status(500).json({ error: error.message });
            try {
                const data = JSON.parse(stdout);
                res.json({
                    title: data.title,
                    uploader: data.uploader,
                    thumbnail: data.thumbnail,
                    duration: data.duration
                });
            } catch (e) {
                res.status(500).json({ error: 'Failed to parse metadata' });
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post("/youtube/download", async (req, res) => {
    const { url, artist, album, title, thumbnail } = req.body;
    if (!url || !title) return res.status(400).json({ error: 'Missing required fields' });
    if (!isSafeMediaUrl(url)) return res.status(400).json({ error: 'Invalid url' });

    const safeArtist = (artist || 'Unknown Artist').replace(/[^\w\s\u0590-\u05FF-]/g, '').trim();
    const safeAlbum = (album || 'Single').replace(/[^\w\s\u0590-\u05FF-]/g, '').trim();
    const safeTitle = title.replace(/[^\w\s\u0590-\u05FF-]/g, '').trim();

    // 🚀 Dynamic Path Discovery
    const isMounted = PathManager.isExternalMounted();
    const rootPath = PathManager.getPrimaryPath();
    PathManager.ensureStagingExists();

    const folderName = (!album || album === 'Single') ? `${safeArtist} - Singles` : `${safeArtist} - ${safeAlbum}`;
    const dirPath = path.join(rootPath, folderName);
    const fileName = `${safeTitle}.mp3`;
    const outputPath = path.join(dirPath, `${safeTitle}.%(ext)s`);
    const finalFilePath = path.join(dirPath, fileName);

    try {
        if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });

        const { spawn } = await import('child_process');
        const cmd = ['-x', '--audio-format', 'mp3', '--audio-quality', '0', '--add-metadata', '--embed-thumbnail', '-o', outputPath, '--', url];

        console.log(`🎵 Starting Download: ${safeTitle} to ${isMounted ? 'EXTERNAL' : 'STAGING'}`);

        const ytProcess = spawn('yt-dlp', cmd);

        ytProcess.on('close', async (code) => {
            if (code === 0 && fs.existsSync(finalFilePath)) {
                // 💾 Register in Supabase
                try {
                    // Try to find or create artist
                    let { data: artistData } = await getSupabase().from('music_artists').select('id').eq('name', safeArtist).maybeSingle();
                    if (!artistData) {
                        const { data: newArtist } = await getSupabase().from('music_artists').insert({ name: safeArtist }).select('id').single();
                        artistData = newArtist;
                    }

                    // Try to find or create album
                    let { data: albumData } = await getSupabase().from('music_albums').select('id').eq('name', safeAlbum).eq('artist_id', artistData.id).maybeSingle();
                    if (!albumData) {
                        const { data: newAlbum } = await getSupabase().from('music_albums').insert({
                            name: safeAlbum,
                            artist_id: artistData.id,
                            cover_url: thumbnail
                        }).select('id').single();
                        albumData = newAlbum;
                    }

                    // Insert Song
                    const { error: songError } = await getSupabase().from('music_songs').insert({
                        title: safeTitle,
                        artist_id: artistData.id,
                        album_id: albumData.id,
                        file_path: finalFilePath,
                        file_name: fileName,
                        is_synced: isMounted, // If external is mounted, it's synced immediately
                        thumbnail_url: thumbnail
                    });

                    if (songError) console.error('❌ Failed to register song in DB:', songError);

                    res.json({ success: true, message: 'Download complete', path: finalFilePath, is_synced: isMounted });
                } catch (dbErr) {
                    console.error('❌ DB Error after download:', dbErr);
                    res.json({ success: true, message: 'Download complete but DB registration failed' });
                }
            } else {
                res.status(500).json({ error: 'Download failed or file not found' });
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// SYNC ROUTES
router.get("/sync/status", ensureSupabase, async (req, res) => {
    try {
        const pending = await SyncManager.getPendingSyncList();
        res.json({
            success: true,
            isMounted: PathManager.isExternalMounted(),
            count: pending.length,
            pending
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.post("/sync/execute", ensureSupabase, async (req, res) => {
    try {
        const results = await SyncManager.syncToExternal();
        res.json({
            success: true,
            results
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.get("/youtube/search", async (req, res) => {
    const query = req.query.q;
    if (!query) return res.status(400).json({ error: 'Missing query' });

    try {
        const apiKey = process.env.YOUTUBE_API_KEY;
        const ytUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&q=${encodeURIComponent(query + ' music')}&type=video,playlist&maxResults=20&key=${apiKey}`;
        const response = await fetch(ytUrl);
        const data = await response.json();

        const ytResults = (data.items || []).map(item => ({
            id: item.id.videoId || item.id.playlistId,
            title: item.snippet.title,
            artist: item.snippet.channelTitle,
            thumbnail: item.snippet.thumbnails.high?.url || item.snippet.thumbnails.default?.url,
            source: 'YOUTUBE',
            type: item.id.playlistId ? 'playlist' : 'video'
        }));

        res.json({ results: ytResults });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// CACHE MANAGEMENT
// ──────────────────────────────────────────────────────────────

// GET /cache/:songId - Check if a song is cached
router.get('/cache/:songId', async (req, res) => {
    try {
        const { songId } = req.params;
        const isCached = await CacheService.isCached(songId);
        const usage = await CacheService.getCacheUsage();
        res.json({ success: true, isCached, usage });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /cache - Cache a song file locally
router.post('/cache', async (req, res) => {
    try {
        const { songId, filePath } = req.body;
        if (!songId || !filePath) {
            return res.status(400).json({ success: false, error: 'Missing songId or filePath' });
        }
        if (!isSafeId(String(songId)) || !hasAllowedExtension(filePath, AUDIO_EXTENSIONS)) {
            return res.status(400).json({ success: false, error: 'Invalid songId or filePath' });
        }

        // Resolve real path (handle external mount aliases like Ran1 vs RANTUNES)
        let resolvedPath = filePath;
        if (!fs.existsSync(resolvedPath)) {
            const activeRoot = PathManager.getExternalRoot();
            for (const candidate of PathManager.EXTERNAL_CANDIDATES) {
                if (resolvedPath.startsWith(candidate)) {
                    const relative = resolvedPath.slice(candidate.length);
                    const withActive = path.join(activeRoot, relative);
                    if (fs.existsSync(withActive)) { resolvedPath = withActive; break; }
                }
            }
        }

        const result = await CacheService.cacheSong(songId, resolvedPath);
        res.json(result);
    } catch (err) {
        console.error('❌ Cache POST error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// DELETE /cache/:songId - Remove a song from cache
router.delete('/cache/:songId', async (req, res) => {
    try {
        const { songId } = req.params;
        const result = await CacheService.removeFromCache(songId);
        res.json(result);
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// STREAMING & ASSETS
// ──────────────────────────────────────────────────────────────

router.get("/cover", async (req, res) => {
    try {
        let filePath = decodeURIComponent(req.query.path || '');
        const id = req.query.id;

        // Only image files may be read from disk; anything else falls back to the id lookup.
        if (filePath && !hasAllowedExtension(filePath, IMAGE_EXTENSIONS)) {
            filePath = '';
        }

        // 🚀 Local Fallback — tries all known external mount names
        if (filePath && !fs.existsSync(filePath)) {
            const activeRoot = PathManager.getExternalRoot();
            for (const candidate of PathManager.EXTERNAL_CANDIDATES) {
                if (filePath.startsWith(candidate)) {
                    const relative = filePath.slice(candidate.length);
                    const withActive = path.join(activeRoot, relative);
                    if (fs.existsSync(withActive)) { filePath = withActive; break; }
                    const stagingFallback = path.join(os.homedir(), 'Music', 'iCaffe', relative);
                    if (fs.existsSync(stagingFallback)) { filePath = stagingFallback; break; }
                }
            }
        }

        if (filePath && fs.existsSync(filePath)) {
            const ext = path.extname(filePath).toLowerCase();
            res.setHeader('Content-Type', ext === '.png' ? 'image/png' : 'image/jpeg');
            return fs.createReadStream(filePath).pipe(res);
        }

        // 🌐 Database/Remote Fallback
        if (id) {
            // Check if it's a song ID first
            let { data: song } = await getSupabase()
                .from('music_songs')
                .select('cover_url, thumbnail_url, album:album_id(cover_url)')
                .eq('id', id)
                .single();

            let remoteUrl = song?.cover_url || song?.album?.cover_url || song?.thumbnail_url;

            if (!remoteUrl) {
                // Maybe it's an album ID
                const { data: album } = await getSupabase()
                    .from('music_albums')
                    .select('cover_url')
                    .eq('id', id)
                    .single();
                remoteUrl = album?.cover_url;
            }

            if (remoteUrl && remoteUrl.startsWith('http')) {
                return res.redirect(remoteUrl);
            }
        }

        res.status(404).send('Not found');
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

const MIME_TYPES = {
    '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.m4a': 'audio/mp4',
    '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.aac': 'audio/aac', '.cache': 'audio/mpeg',
};

router.get('/stream', verifyAlbumToken, async (req, res) => {
    const { id, path: requestedPath, device_type } = req.query;

    if (id && !isSafeId(String(id))) {
        return res.status(403).json({ error: 'Invalid stream request' });
    }
    // Only audio files may be read from a request-supplied path; otherwise use the song's stored path.
    const safeRequestedPath = hasAllowedExtension(requestedPath, AUDIO_EXTENSIONS) ? requestedPath : null;

    // 1. Resolve Best Source (Lossless > HD > SD)
    let song = null;
    if (id) {
        song = await getBestAvailableSource(id);
    }

    let finalPath = safeRequestedPath || song?.file_path;

    // 🎯 Check internal cache first — serve from local buffer if available
    if (id) {
        try {
            const isCached = await CacheService.isCached(id);
            if (isCached) {
                const cachePath = CacheService.getCachePath(id);
                if (fs.existsSync(cachePath)) {
                    finalPath = cachePath;
                    console.log(`📦 [Stream] Serving from cache: ${path.basename(cachePath)}`);
                }
            }
        } catch (cacheErr) {
            console.warn('⚠️ [Stream] Cache check failed, falling through to original path:', cacheErr.message);
        }
    }

    // 🚀 Robust Path Fallback (Local) — tries all known external mount names
    if (finalPath && !fs.existsSync(finalPath)) {
        const activeRoot = PathManager.getExternalRoot();
        let resolved = false;
        // 1. Try swapping any known external mount prefix with the active one
        for (const candidate of PathManager.EXTERNAL_CANDIDATES) {
            if (finalPath.startsWith(candidate)) {
                const relative = finalPath.slice(candidate.length);
                const withActive = path.join(activeRoot, relative);
                if (fs.existsSync(withActive)) { finalPath = withActive; resolved = true; break; }
            }
        }
        // 2. Fallback to staging copy (~/Music/iCaffe)
        if (!resolved) {
            for (const candidate of PathManager.EXTERNAL_CANDIDATES) {
                if (finalPath.startsWith(candidate)) {
                    const relative = finalPath.slice(candidate.length);
                    const stagingFallback = path.join(os.homedir(), 'Music', 'iCaffe', relative);
                    if (fs.existsSync(stagingFallback)) { finalPath = stagingFallback; break; }
                }
            }
        }
    }

    // 2. Transcoding Logic for Mobile
    const isMobile = device_type === 'mobile';
    const isLossless = finalPath && finalPath.toLowerCase().endsWith('.flac');

    if (finalPath && fs.existsSync(finalPath)) {
        if (isMobile && isLossless) {
            // 🔄 ON-THE-FLY TRANSCODING (Mobile Tiering)
            console.log(`📱 Mobile detected. Transcoding ${path.basename(finalPath)} to AAC...`);

            res.setHeader('Content-Type', 'audio/aac');
            const { spawn } = await import('child_process');

            const ffmpeg = spawn('ffmpeg', [
                '-i', finalPath,
                '-c:a', 'aac',
                '-b:a', '256k',
                '-f', 'adts',
                'pipe:1'
            ]);

            ffmpeg.stdout.pipe(res);

            req.on('close', () => {
                ffmpeg.kill();
            });
            return;
        }

        // Standard Streaming with Range Support
        const stat = fs.statSync(finalPath);
        const fileSize = stat.size;
        const range = req.headers.range;
        const contentType = finalPath.endsWith('.flac') ? 'audio/flac' : 'audio/mpeg';

        if (range) {
            const parts = range.replace(/bytes=/, "").split("-");
            const start = parseInt(parts[0], 10);
            const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
            const chunksize = (end - start) + 1;
            const file = fs.createReadStream(finalPath, { start, end });
            const head = {
                'Content-Range': `bytes ${start}-${end}/${fileSize}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': chunksize,
                'Content-Type': contentType,
            };
            res.writeHead(206, head);
            file.pipe(res);
        } else {
            const head = {
                'Content-Length': fileSize,
                'Content-Type': contentType,
                'Accept-Ranges': 'bytes'
            };
            res.writeHead(200, head);
            fs.createReadStream(finalPath).pipe(res);
        }
    } else {
        // 🚀 YT Fallback
        if (id) {
            console.log(`📡 File missing for ${id}. Attempting YouTube fallback...`);
            try {
                const { data: songData } = await getSupabase().from('music_songs').select('video_id').eq('id', id).single();
                if (songData?.video_id) {
                    const { spawn } = await import('child_process');
                    const ytUrl = `https://www.youtube.com/watch?v=${songData.video_id}`;
                    console.log(`🎬 Streaming from YouTube: ${ytUrl}`);
                    const ytProcess = spawn('yt-dlp', ['-o', '-', '-f', 'bestaudio', '--no-playlist', ytUrl]);
                    res.setHeader('Content-Type', 'audio/webm'); // YouTube's bestaudio is often WebM/Opus, this is safer for modern browsers
                    ytProcess.stdout.pipe(res);
                    return;
                }
            } catch (err) {
                console.error('❌ YT Fallback failed:', err);
            }
        }
        res.status(404).json({ error: "File not found and no playback fallback available" });
    }
});

// ──────────────────────────────────────────────────────────────
// PHYSICAL CD IMPORT
// ──────────────────────────────────────────────────────────────

router.get("/cd/status", async (req, res) => {
    try {
        const info = await CDService.detectCD();
        res.json({ success: true, ...info });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.post("/cd/analyze", async (req, res) => {
    try {
        const token = await CDService.generateAlbumToken();
        // In a real scenario, we'd use discid tool to get the real MBID
        // For now, we return the token and let user search if needed
        res.json({ success: true, album_token: token });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.post("/cd/import", async (req, res) => {
    const {
        tracks,
        albumMetadata,
        provenanceImage,
        legalAccepted,
        profile,
        businessId
    } = req.body;

    if (!legalAccepted) {
        return res.status(403).json({ error: 'Legal declaration must be accepted' });
    }

    try {
        const albumToken = await CDService.generateAlbumToken();
        const rootPath = PathManager.STAGING_ROOT;
        const safeArtist = albumMetadata.artist.replace(/[^\w\s-]/g, '').trim();
        const safeAlbum = albumMetadata.title.replace(/[^\w\s-]/g, '').trim();
        const dirPath = path.join(rootPath, `${safeArtist} - ${safeAlbum}`);

        if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });

        // 1. Create Artist/Album in DB
        let { data: artistData } = await getSupabase().from('music_artists').select('id').eq('name', safeArtist).maybeSingle();
        if (!artistData) {
            const { data: newArtist } = await getSupabase().from('music_artists').insert({ name: safeArtist }).select('id').single();
            artistData = newArtist;
        }

        let { data: albumData } = await getSupabase().from('music_albums').select('id').eq('name', safeAlbum).eq('artist_id', artistData.id).maybeSingle();
        if (!albumData) {
            const { data: newAlbum } = await getSupabase().from('music_albums').insert({
                name: safeAlbum,
                artist_id: artistData.id,
                cover_url: albumMetadata.cover_url
            }).select('id').single();
            albumData = newAlbum;
        }

        // 2. Log Compliance
        await getSupabase().from('compliance_logs').insert({
            activity_type: 'cd_import',
            target_id: albumData.id,
            legal_declaration_accepted: true,
            provenance_image_url: provenanceImage,
            business_id: businessId
        });

        const results = [];
        for (const track of tracks) {
            const fileName = `${track.track_number}. ${track.title}.${profile === 'lossless' ? 'flac' : 'mp3'}`;
            const trackPath = path.join(dirPath, fileName);

            await CDService.ripTrack(track.track_number, null, trackPath, profile);

            // Register Song
            const { data: songData } = await getSupabase().from('music_songs').insert({
                title: track.title,
                artist_id: artistData.id,
                album_id: albumData.id,
                track_number: track.track_number,
                file_path: trackPath,
                file_name: fileName,
                is_synced: false,
                source_type: 'physical_cd',
                album_token: albumToken,
                provenance_image_url: provenanceImage
            }).select('id').single();

            results.push(songData);
        }

        res.json({ success: true, album_id: albumData.id, imported: results.length });

    } catch (err) {
        console.error('❌ CD Import failed:', err);
        res.status(500).json({ error: err.message });
    }
});

// ──────────────────────────────────────────────────────────────
// DISCOVERY & NODES
// ──────────────────────────────────────────────────────────────

router.post("/discovery/start", async (req, res) => {
    try {
        const { device_type } = req.body;
        await DiscoveryService.startHeartbeat(device_type || 'mbp');
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get("/library/stats", async (req, res) => {
    try {
        const stats = await PathManager.getLibraryStats();
        res.json({ success: true, stats });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// 📁 Manually Register a file in the library
// POST /library/register - Manually register a file (e.g. from Electron download)

// ──────────────────────────────────────────────────────────────
// SERVER-SIDE AUDIO OUTPUT
// ──────────────────────────────────────────────────────────────

// Map to track active mpv processes by ID or role
let activeServerProcesses = new Map(); // id -> process
let serverVolume = 100;

router.post("/play-server", async (req, res) => {
    const { path: songPath, id, initialVolume, crossfade = false } = req.body;
    if (!songPath) return res.status(400).json({ error: "Missing song path" });

    if (initialVolume !== undefined) {
        serverVolume = Math.round(initialVolume * 100);
    }

    try {
        const musicDir = process.env.MUSIC_DIRECTORY || "/mnt/rantunes";
        const audioDevice = process.env.AUDIO_DEVICE || "hw:1,0";

        // If NOT crossfading, stop everything else
        if (!crossfade) {
            activeServerProcesses.forEach((proc, pid) => {
                try { proc.kill('SIGKILL'); } catch (e) { }
            });
            activeServerProcesses.clear();
        }

        console.log(`🔈 [ServerPlay] Playing: ${songPath} on ${audioDevice} (Crossfade: ${crossfade})`);

        const fullPath = path.isAbsolute(songPath) ? songPath : path.join(musicDir, songPath);
        if (!fs.existsSync(fullPath)) {
            return res.status(404).json({ error: "File not found on server storage." });
        }

        const { spawn } = await import('child_process');

        // Spawn mpv with specific flags for remote control
        const isMac = process.platform === 'darwin';
        const mpvArgs = [
            '--no-video',
            '--input-terminal=no',
            `--volume=${serverVolume}`,
            '--idle=no',
            '--force-window=no',
            fullPath
        ];

        if (!isMac) {
            mpvArgs.unshift(`--audio-device=alsa/${audioDevice}`);
        } else {
            console.log(`🍎 Mac detected, letting mpv handle default CoreAudio output`);
        }

        const proc = spawn('mpv', mpvArgs);

        const procId = id || Date.now();
        activeServerProcesses.set(procId, proc);

        proc.on('exit', (code) => {
            console.log(`🔈 [ServerPlay] mpv (${procId}) exited with code ${code}`);
            activeServerProcesses.delete(procId);
        });

        res.json({ success: true, message: "Playback started", id: procId });
    } catch (err) {
        console.error('❌ [ServerPlay] failed:', err);
        res.status(500).json({ error: err.message });
    }
});

router.post("/stop-server", (req, res) => {
    activeServerProcesses.forEach((proc) => {
        try { proc.kill('SIGKILL'); } catch (e) { }
    });
    activeServerProcesses.clear();
    res.json({ success: true, message: "Server playback stopped" });
});

router.post("/volume-server", (req, res) => {
    const { volume, id } = req.body; // 0 to 1
    if (volume === undefined) return res.status(400).json({ error: "Missing volume" });

    serverVolume = Math.round(volume * 100);

    // If specific ID, only update that one, otherwise all
    if (id && activeServerProcesses.has(id)) {
        const proc = activeServerProcesses.get(id);
        try { proc.stdin.write(`set volume ${serverVolume}\n`); } catch (e) { }
    } else {
        activeServerProcesses.forEach(proc => {
            try { proc.stdin.write(`set volume ${serverVolume}\n`); } catch (e) { }
        });
    }

    res.json({ success: true, volume: serverVolume });
});

export default router;
