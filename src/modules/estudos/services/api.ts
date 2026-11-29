import { supabase } from './supabase';
import { confirmConcursoDeletion, isMissingOptionalScheduleColumn, mergeCourseSchedulePreferences, readSchedulePages } from '../utils/persistence';
import { calculatePhaseWeights } from '../utils/phaseWeights';
import { COURSE_REVIEW_PREFS_KEY, mergeCourseReviewPreferencesMaps } from '../utils/reviewPreferences';
import { Concurso, StudySession, Simulado, ScheduledStudy, DailyGoal, LogEntry, Profile } from '../types';

// Generic helper to get user from local session cache without HTTP network requests
const getAuthUser = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.user || null;
};

// Generic helper for error handling
const handleRequest = async <T>(request: PromiseLike<{ data: T | null; error: any }> | any): Promise<T | null> => {
    const { data, error } = await request;
    if (error) {
        console.error('Supabase API Error:', JSON.stringify(error, null, 2));
        throw error;
    }
    return data;
};

export const api = {
    // Profiles
    profiles: {
        get: async () => {
            const user = await getAuthUser();
            if (!user) return null;
            return handleRequest(supabase.from('profiles').select('id, name, metadata, avatar').eq('id', user.id).single());
        },
        update: async (updates: Partial<Profile>) => handleRequest(supabase.from('profiles').update(updates).eq('id', (await getAuthUser())?.id)),
    },

    // Settings (stored in user_preferences & profiles.metadata)
    settings: {
        get: async () => {
            const user = await getAuthUser();
            if (!user) return null;
            
            try {
                const { data: prefs } = await supabase
                    .from('user_preferences')
                    .select('hub_bg_image_url')
                    .eq('user_id', user.id)
                    .maybeSingle();

                if (prefs?.hub_bg_image_url) {
                    const payload = JSON.parse(prefs.hub_bg_image_url);
                    if (payload?.settings) {
                        const s = payload.settings;
                        const res: any = { ...s };
                        if (s.estudos_custom_review_days) {
                            try { res.customReviewDays = JSON.parse(s.estudos_custom_review_days); } catch (e) {}
                        }
                        if (s.estudos_disabled_reviews_map) {
                            try { res.disabledReviewsMap = JSON.parse(s.estudos_disabled_reviews_map); } catch (e) {}
                        }
                        if (s.estudos_deleted_review_ids) {
                            try { res.deletedReviewIds = JSON.parse(s.estudos_deleted_review_ids); } catch (e) {}
                        }
                        if (s.estudos_weights_by_course) {
                            try {
                                let parsed = typeof s.estudos_weights_by_course === 'string'
                                    ? JSON.parse(s.estudos_weights_by_course)
                                    : s.estudos_weights_by_course;
                                if (typeof parsed === 'string') parsed = JSON.parse(parsed);
                                res.estudos_weights_by_course = parsed;
                            } catch (e) {}
                        }
                        if (s.gp_concurso_edulevels_map) {
                            try {
                                let parsed = typeof s.gp_concurso_edulevels_map === 'string'
                                    ? JSON.parse(s.gp_concurso_edulevels_map)
                                    : s.gp_concurso_edulevels_map;
                                if (typeof parsed === 'string') parsed = JSON.parse(parsed);
                                res.gp_concurso_edulevels_map = parsed;
                            } catch (e) {}
                        }
                        if (s.gp_concurso_results_map) {
                            try {
                                let parsed = typeof s.gp_concurso_results_map === 'string'
                                    ? JSON.parse(s.gp_concurso_results_map)
                                    : s.gp_concurso_results_map;
                                if (typeof parsed === 'string') parsed = JSON.parse(parsed);
                                res.gp_concurso_results_map = parsed;
                            } catch (e) {}
                        }
                        if (s.estudos_review_days_locked !== undefined) {
                            res.isReviewDaysLocked = s.estudos_review_days_locked === 'true';
                            res.estudos_review_days_locked = s.estudos_review_days_locked;
                        }
                        return res;
                    }
                }
            } catch (e) {}

            const profile = await handleRequest<any>(supabase.from('profiles').select('metadata').eq('id', user.id).single()).catch(() => null);
            return profile?.metadata || {};
        },
        update: async (metadataUpdates: any, requireCloudSave = false) => {
            const user = await getAuthUser();
            if (!user && requireCloudSave) throw new Error('Sessão indisponível para salvar o cronograma.');
            if (!user) return null;

            try {
                const { data: prefs, error: readError } = await supabase
                    .from('user_preferences')
                    .select('hub_bg_type, hub_bg_color, hub_bg_image_url')
                    .eq('user_id', user.id)
                    .maybeSingle();
                if (requireCloudSave && readError) throw readError;

                let currentSettings: Record<string, string | null> = {};
                if (prefs?.hub_bg_image_url) {
                    try {
                        const payload = JSON.parse(prefs.hub_bg_image_url);
                        currentSettings = payload?.settings || {};
                    } catch (e) {}
                }

                if (metadataUpdates.gp_concurso_edulevels_map) {
                    currentSettings['gp_concurso_edulevels_map'] = typeof metadataUpdates.gp_concurso_edulevels_map === 'string'
                        ? metadataUpdates.gp_concurso_edulevels_map
                        : JSON.stringify(metadataUpdates.gp_concurso_edulevels_map);
                }
                if (metadataUpdates.gp_concurso_results_map) {
                    currentSettings['gp_concurso_results_map'] = typeof metadataUpdates.gp_concurso_results_map === 'string'
                        ? metadataUpdates.gp_concurso_results_map
                        : JSON.stringify(metadataUpdates.gp_concurso_results_map);
                }
                if (metadataUpdates.customReviewDays) {
                    currentSettings['estudos_custom_review_days'] = JSON.stringify(metadataUpdates.customReviewDays);
                }
                if (metadataUpdates.disabledReviewsMap) {
                    currentSettings['estudos_disabled_reviews_map'] = JSON.stringify(metadataUpdates.disabledReviewsMap);
                }
                if (metadataUpdates.deletedReviewIds) {
                    currentSettings['estudos_deleted_review_ids'] = JSON.stringify(metadataUpdates.deletedReviewIds);
                }
                if (metadataUpdates.estudos_weights_locked !== undefined) {
                    currentSettings['estudos_weights_locked'] = String(metadataUpdates.estudos_weights_locked);
                }
                if (metadataUpdates.estudos_review_days_locked !== undefined) {
                    currentSettings['estudos_review_days_locked'] = String(metadataUpdates.estudos_review_days_locked);
                }
                if (metadataUpdates.isReviewDaysLocked !== undefined) {
                    currentSettings['estudos_review_days_locked'] = String(metadataUpdates.isReviewDaysLocked);
                }
                Object.keys(metadataUpdates).forEach(k => {
                    const val = metadataUpdates[k];
                    if (val === null || val === undefined) return;
                    if (k === 'cp_cronograma_prefs_map') {
                        currentSettings[k] = JSON.stringify(mergeCourseSchedulePreferences(currentSettings[k], val, true));
                        return;
                    }
                    if (k === COURSE_REVIEW_PREFS_KEY) {
                        currentSettings[k] = JSON.stringify(mergeCourseReviewPreferencesMaps(currentSettings[k], val));
                        return;
                    }
                    if (k === 'estudos_weights_by_course') {
                        let previousWeights = {};
                        try {
                            previousWeights = JSON.parse(currentSettings[k] || '{}');
                            if (typeof previousWeights === 'string') previousWeights = JSON.parse(previousWeights);
                        } catch {}
                        const updatedWeights = typeof val === 'string' ? JSON.parse(val) : val;
                        currentSettings[k] = JSON.stringify({ ...previousWeights, ...updatedWeights });
                        return;
                    }
                    if (typeof val === 'string') {
                        currentSettings[k] = val;
                    } else if (typeof val === 'number' || typeof val === 'boolean') {
                        currentSettings[k] = String(val);
                    } else if (typeof val === 'object') {
                        try {
                            currentSettings[k] = JSON.stringify(val);
                        } catch (e) {}
                    }
                });

                const newPayload = {
                    updatedAt: Date.now(),
                    settings: currentSettings
                };

                const { error: saveError } = await supabase.from('user_preferences').upsert({
                    user_id: user.id,
                    hub_bg_type: prefs?.hub_bg_type || 'default',
                    hub_bg_color: prefs?.hub_bg_color || '#ffffff',
                    hub_bg_image_url: JSON.stringify(newPayload)
                }, { onConflict: 'user_id' });
                if (requireCloudSave && saveError) throw saveError;
                if (requireCloudSave) return null;
            } catch (e) {
                if (requireCloudSave) throw e;
            }

            const profile = await handleRequest<any>(supabase.from('profiles').select('metadata').eq('id', user.id).single()).catch(() => null);
            const currentMetadata = profile?.metadata || {};
            const newMetadata = { ...currentMetadata, ...metadataUpdates };
            if (metadataUpdates[COURSE_REVIEW_PREFS_KEY]) {
                newMetadata[COURSE_REVIEW_PREFS_KEY] = mergeCourseReviewPreferencesMaps(
                    currentMetadata[COURSE_REVIEW_PREFS_KEY], metadataUpdates[COURSE_REVIEW_PREFS_KEY]
                );
            }
            if (metadataUpdates.estudos_weights_by_course &&
                typeof metadataUpdates.estudos_weights_by_course === 'object' &&
                typeof currentMetadata.estudos_weights_by_course !== 'string') {
                newMetadata.estudos_weights_by_course = {
                    ...currentMetadata.estudos_weights_by_course, ...metadataUpdates.estudos_weights_by_course
                };
            }
            return handleRequest(supabase.from('profiles').update({ metadata: newMetadata }).eq('id', user.id)).catch(() => null);
        }
    },

    // Concursos
    concursos: {
        list: async (): Promise<Concurso[]> => {
            const user = await getAuthUser();
            if (!user) return [];
            const baseColumns = 'id, name, banca, start_date, target_date, subjects, category_id, image_url';
            const extendedColumns = `${baseColumns}, education_level, status, placement`;
            const list = (columns: string) => supabase.from('concursos').select(columns)
                .eq('user_id', user.id).order('created_at', { ascending: false });

            const isColumnError = (err: any) => {
                if (!err) return false;
                return err.code === '42703' || err.code === 'PGRST204' || (typeof err.message === 'string' && (err.message.includes('education_level') || err.message.includes('status') || err.message.includes('placement') || err.message.includes('schema cache') || err.message.includes('column')));
            };

            let result = await list(`${extendedColumns}, phase_weighting`);
            if (isColumnError(result.error) && !result.error?.message.includes('phase_weighting')) {
                result = await list(`${baseColumns}, phase_weighting`);
            }
            if (isColumnError(result.error) && result.error?.message.includes('phase_weighting')) {
                result = await list(extendedColumns);
                if (isColumnError(result.error)) result = await list(baseColumns);
            }

            // Carrega mapa de escolaridade e resultados do storage local como fallback
            let localEduMap: Record<string, string> = {};
            try {
                const raw = localStorage.getItem('gp_concurso_edulevels_map');
                if (raw) localEduMap = JSON.parse(raw);
            } catch (e) {}

            let localResultsMap: Record<string, { status?: 'approved' | 'rejected'; placement?: number }> = {};
            try {
                const raw = localStorage.getItem('gp_concurso_results_map');
                if (raw) localResultsMap = JSON.parse(raw);
            } catch (e) {}

            const data = await handleRequest<any[]>(result);
            return (data || []).map((c: any) => {
                const resInfo = localResultsMap[c.id];
                return {
                    id: c.id,
                    name: c.name,
                    banca: c.banca,
                    startDate: c.start_date,
                    targetDate: c.target_date,
                    subjects: c.subjects || [],
                    phaseWeighting: c.phase_weighting ?? undefined,
                    categoryId: c.category_id,
                    imageUrl: c.image_url,
                    educationLevel: c.education_level || localEduMap[c.id] || localStorage.getItem(`gp_concurso_edulevel_${c.id}`) || undefined,
                    status: c.status || resInfo?.status || undefined,
                    placement: c.placement !== undefined ? c.placement : (resInfo?.placement !== undefined ? resInfo.placement : undefined)
                };
            });
        },
        upsert: async (concurso: Concurso) => {
            const user = await getAuthUser();
            if (!user) throw new Error('Not authenticated');
            const { errors } = calculatePhaseWeights(concurso.phaseWeighting, concurso.subjects || []);
            if (errors.length) throw new Error(errors.join(' '));

            // Salva no mapa local de resultados
            try {
                const raw = localStorage.getItem('gp_concurso_results_map');
                const map = raw ? JSON.parse(raw) : {};
                if (concurso.status) {
                    map[concurso.id] = { status: concurso.status, placement: concurso.placement };
                } else {
                    delete map[concurso.id];
                }
                localStorage.setItem('gp_concurso_results_map', JSON.stringify(map));
            } catch (e) {}

            // Map camelCase to snake_case for DB
            const dbPayload: any = {
                // Include ID if it exists and is not a temp ID
                id: (concurso.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(concurso.id)) ? concurso.id : undefined,
                user_id: user.id,
                name: concurso.name,
                banca: concurso.banca,
                start_date: concurso.startDate || null,
                target_date: concurso.targetDate || null,
                category_id: concurso.categoryId || null,
                image_url: concurso.imageUrl || null,
                education_level: concurso.educationLevel || null,
                status: concurso.status || null,
                placement: concurso.placement ?? null,
                subjects: concurso.subjects || []
            };
            if (concurso.phaseWeighting) dbPayload.phase_weighting = concurso.phaseWeighting;

            const isColumnError = (err: any) => {
                if (!err) return false;
                return err.code === '42703' || err.code === 'PGRST204' || (typeof err.message === 'string' && (err.message.includes('education_level') || err.message.includes('status') || err.message.includes('placement') || err.message.includes('image_url') || err.message.includes('schema cache') || err.message.includes('column')));
            };

            const isPayloadTooLargeError = (err: any) => {
                if (!err) return false;
                return err.code === '413' || (typeof err.message === 'string' && (err.message.includes('payload') || err.message.includes('large') || err.message.includes('entity too large')));
            };

            let result = await supabase.from('concursos').upsert(dbPayload).select().single();
            let columnFailed = false;

            if (isColumnError(result.error)) {
                columnFailed = true;
                // Retry sem status e placement caso ainda nao existam na tabela direta do Supabase
                const { status, placement, ...payloadWithoutStatus } = dbPayload;
                result = await supabase.from('concursos').upsert(payloadWithoutStatus).select().single();
                if (isColumnError(result.error)) {
                    const { education_level, ...payloadWithoutEdu } = payloadWithoutStatus;
                    result = await supabase.from('concursos').upsert(payloadWithoutEdu).select().single();
                    if (isColumnError(result.error) || isPayloadTooLargeError(result.error)) {
                        const { image_url, ...payloadWithoutBoth } = payloadWithoutEdu;
                        result = await supabase.from('concursos').upsert(payloadWithoutBoth).select().single();
                    }
                }
            } else if (isPayloadTooLargeError(result.error)) {
                const { image_url, ...payloadWithoutImg } = dbPayload;
                result = await supabase.from('concursos').upsert(payloadWithoutImg).select().single();
                if (isColumnError(result.error)) {
                    columnFailed = true;
                    const { status, placement, education_level, ...payloadMin } = payloadWithoutImg;
                    result = await supabase.from('concursos').upsert(payloadMin).select().single();
                }
            }

            // Se a coluna de escolaridade não existe no banco, persiste a escolaridade na nuvem via settings
            if (columnFailed && concurso.educationLevel && concurso.id) {
                try {
                    const raw = localStorage.getItem('gp_concurso_edulevels_map') || '{}';
                    const map = JSON.parse(raw);
                    map[concurso.id] = concurso.educationLevel;
                    localStorage.setItem('gp_concurso_edulevels_map', JSON.stringify(map));
                    api.settings.update({ gp_concurso_edulevels_map: map }).catch(() => {});
                } catch (e) {}
            }

            if (result.error?.message.includes('phase_weighting')) {
                throw new Error('O banco precisa da migração de fases e pesos para salvar esta configuração.');
            }
            const data = await handleRequest<any>(Promise.resolve(result));
            if (!data) return null as any;

            // Retorna formato Concurso padronizado
            return {
                id: data.id,
                name: data.name,
                banca: data.banca,
                startDate: data.start_date,
                targetDate: data.target_date,
                subjects: data.subjects || [],
                phaseWeighting: data.phase_weighting ?? undefined,
                categoryId: data.category_id,
                imageUrl: data.image_url || concurso.imageUrl,
                educationLevel: data.education_level || concurso.educationLevel
            } as Concurso;
        },
        delete: async (id: string) => {
            const user = await getAuthUser();
            if (!user) throw new Error('Sessão expirada. Entre novamente para excluir o edital.');
            const rows = await handleRequest<{ id: string }[]>(
                supabase.from('concursos').delete().eq('id', id).eq('user_id', user.id).select('id')
            );
            await confirmConcursoDeletion(rows, () => handleRequest<{ id: string }>(
                supabase.from('concursos').select('id').eq('id', id).eq('user_id', user.id).maybeSingle()
            ));
        },
        deleteAll: async () => {
            const user = await getAuthUser();
            if (user) {
                try {
                    localStorage.removeItem('gp_concurso_edulevels_map');
                    api.settings.update({ gp_concurso_edulevels_map: {} }).catch(() => {});
                } catch (e) {}
                return handleRequest(supabase.from('concursos').delete().eq('user_id', user.id));
            }
        },
    },

    // Study Sessions
    sessions: {
        list: async (range?: { from: string; before: string }) => {
            const user = await getAuthUser();
            if (!user) return [];
            // Try selecting with questions_link and activity_type; fall back if columns don't exist
            const select = (columns: string) => {
                let query = supabase.from('study_sessions').select(columns).eq('user_id', user.id);
                if (range) query = query.gte('date', range.from).lt('date', range.before);
                return query.order('date', { ascending: false });
            };
            let result = await select('id,user_id,subject_id,topic_id,duration_minutes,date,questions_done,questions_correct,is_simulado,activity_type,questions_link');
            if (result.error && result.error.code === '42703') {
                result = await select('id,user_id,subject_id,topic_id,duration_minutes,date,questions_done,questions_correct,is_simulado,activity_type');

                if (result.error && result.error.code === '42703') {
                    result = await select('id,user_id,subject_id,topic_id,duration_minutes,date,questions_done,questions_correct,is_simulado');
                }
            }
            const data = result.error ? null : result.data;
            if (result.error && result.error.code !== '42703') {
                console.error('Supabase API Error:', JSON.stringify(result.error, null, 2));
                throw result.error;
            }
            return (data || []).map((s: any) => ({
                id: s.id,
                subjectId: s.subject_id,
                topicId: s.topic_id,
                durationInMinutes: s.duration_minutes,
                date: s.date,
                questionsDone: s.questions_done,
                questionsCorrect: s.questions_correct,
                isSimulado: s.is_simulado,
                activityType: s.activity_type,
                questionsLink: s.questions_link || undefined
            }));
        },
        create: async (session: Omit<StudySession, 'id' | 'user_id' | 'created_at'> & { id?: string }) => {
            const user = await getAuthUser();
            if (!user) throw new Error('Not authenticated');

            const rawDate = session.date;
            // Normaliza para ISO string com hora fixa (meio-dia UTC) para evitar ambiguidade de fuso horario.
            // Se ja e ISO completo (tem 'T'), usa diretamente; se e so data (YYYY-MM-DD), adiciona T12:00:00Z.
            const normalizedDate = rawDate.includes('T')
                ? rawDate
                : `${rawDate}T12:00:00.000Z`;

            const dbPayload = {
                id: session.id, // Allow explicit ID
                user_id: user.id,
                subject_id: session.subjectId,
                topic_id: session.topicId,
                duration_minutes: session.durationInMinutes,
                date: normalizedDate,
                questions_done: session.questionsDone,
                questions_correct: session.questionsCorrect,
                is_simulado: session.isSimulado,
                activity_type: session.activityType || null,
                questions_link: session.questionsLink || null
            };

            // Try with questions_link and activity_type first
            let result = await supabase.from('study_sessions').insert(dbPayload).select().single();
            if (result.error && result.error.code === '42703') {
                // Column questions_link doesn't exist yet -- retry without it
                const { questions_link, ...payloadWithoutLink } = dbPayload as any;
                result = await supabase.from('study_sessions').insert(payloadWithoutLink).select().single();

                if (result.error && result.error.code === '42703') {
                    // activity_type column also doesn't exist yet
                    const { activity_type, ...payloadWithoutBoth } = payloadWithoutLink;
                    result = await supabase.from('study_sessions').insert(payloadWithoutBoth).select().single();
                }
            }
            return handleRequest(Promise.resolve(result));
        },
        update: async (id: string, updates: Partial<StudySession>) => {
            const user = await getAuthUser();
            if (!user) throw new Error('Not authenticated');

            const dbPayload: any = {};
            if (updates.subjectId) dbPayload.subject_id = updates.subjectId;
            if (updates.topicId !== undefined) dbPayload.topic_id = updates.topicId;
            if (updates.durationInMinutes !== undefined) dbPayload.duration_minutes = updates.durationInMinutes;
            if (updates.date) dbPayload.date = updates.date;
            if (updates.questionsDone !== undefined) dbPayload.questions_done = updates.questionsDone;
            if (updates.questionsCorrect !== undefined) dbPayload.questions_correct = updates.questionsCorrect;
            if (updates.isSimulado !== undefined) dbPayload.is_simulado = updates.isSimulado;
            if (updates.activityType !== undefined) {
                dbPayload.activity_type = updates.activityType;
            }
            if (updates.questionsLink !== undefined) {
                dbPayload.questions_link = updates.questionsLink;
            }

            let updateResult = await supabase.from('study_sessions').update(dbPayload).eq('id', id).eq('user_id', user.id);
            if (updateResult.error && updateResult.error.code === '42703') {
                const { questions_link, ...payloadWithoutLink } = dbPayload;
                updateResult = await supabase.from('study_sessions').update(payloadWithoutLink).eq('id', id).eq('user_id', user.id);
                if (updateResult.error && updateResult.error.code === '42703') {
                    const { activity_type, ...payloadWithoutBoth } = payloadWithoutLink;
                    updateResult = await supabase.from('study_sessions').update(payloadWithoutBoth).eq('id', id).eq('user_id', user.id);
                }
            }
            return handleRequest(Promise.resolve(updateResult));
        },
        delete: async (id: string) => {
            const user = await getAuthUser();
            if (!user) return null;
            return handleRequest(supabase.from('study_sessions').delete().eq('id', id).eq('user_id', user.id));
        },
        deleteBySubject: async (subjectId: string) => {
            const user = await getAuthUser();
            if (!user) return null;
            return handleRequest(supabase.from('study_sessions').delete().eq('subject_id', subjectId).eq('user_id', user.id));
        },
        deleteBatch: async (ids: string[]) => {
            if (ids.length === 0) return;
            const user = await getAuthUser();
            if (!user) throw new Error('Not authenticated');
            const chunkSize = 50;
            const chunks: string[][] = [];
            for (let i = 0; i < ids.length; i += chunkSize) {
                chunks.push(ids.slice(i, i + chunkSize));
            }
            await Promise.all(
                chunks.map(chunk =>
                    handleRequest(supabase.from('study_sessions').delete().in('id', chunk).eq('user_id', user.id))
                )
            );
        },
        createBatch: async (sessionsList: (Omit<StudySession, 'id' | 'user_id' | 'created_at'> & { id?: string })[]) => {
            const user = await getAuthUser();
            if (!user) throw new Error('Not authenticated');
            if (sessionsList.length === 0) return [];

            const payloads = sessionsList.map(session => {
                const rawDate = session.date;
                const normalizedDate = rawDate.includes('T') ? rawDate : `${rawDate}T12:00:00.000Z`;
                return {
                    id: session.id || crypto.randomUUID(),
                    user_id: user.id,
                    subject_id: session.subjectId,
                    topic_id: session.topicId || null,
                    duration_minutes: session.durationInMinutes || 0,
                    date: normalizedDate,
                    questions_done: session.questionsDone ?? 0,
                    questions_correct: session.questionsCorrect ?? 0,
                    is_simulado: !!session.isSimulado,
                    activity_type: session.activityType || null,
                    questions_link: session.questionsLink || null
                };
            });

            const chunkSize = 50;
            const created: any[] = [];
            for (let i = 0; i < payloads.length; i += chunkSize) {
                const chunk = payloads.slice(i, i + chunkSize);
                let result = await supabase.from('study_sessions').upsert(chunk, { onConflict: 'id', ignoreDuplicates: true }).select();
                if (result.error && ['42703', 'PGRST204'].includes(result.error.code)) {
                    const fallbackChunk = chunk.map(({ questions_link, activity_type, ...rest }) => rest);
                    result = await supabase.from('study_sessions').upsert(fallbackChunk, { onConflict: 'id', ignoreDuplicates: true }).select();
                }
                if (result.error) throw result.error;
                if (result.data) {
                    created.push(...result.data);
                }
            }
            return created;
        },
        deleteAll: async () => {
            const user = await getAuthUser();
            if (user) return handleRequest(supabase.from('study_sessions').delete().eq('user_id', user.id));
        },
    },

    // Simulados
    simulados: {
        list: async (): Promise<Simulado[]> => {
            const user = await getAuthUser();
            if (!user) return [];
            // Limita aos ultimos 12 meses para reduzir egress do Supabase
            const oneYearAgo = new Date();
            oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
            const dateLimit = oneYearAgo.toISOString().split('T')[0];
            const query = supabase.from('simulados').select('id, name, date, total_questions, results')
                .eq('user_id', user.id).gte('date', dateLimit);
            const data = await handleRequest<any[]>(query.order('date', { ascending: false }));
            return (data || []).map((s: any) => {
                let durationInMinutes = 0;
                let results = s.results;

                // Se results for um objeto com a estrutura nova
                if (s.results && !Array.isArray(s.results) && typeof s.results === 'object') {
                    durationInMinutes = s.results.durationInMinutes || 0;
                    results = s.results.subjectResults || [];
                }

                return {
                    id: s.id,
                    name: s.name,
                    date: s.date,
                    totalQuestions: s.total_questions,
                    results: results,
                    durationInMinutes: durationInMinutes
                };
            });
        },
        create: async (simulado: Omit<Simulado, 'user_id' | 'created_at'> & { id?: string }) => {
            const user = await getAuthUser();
            if (!user) throw new Error('Not authenticated');

            const payloadResults = {
                durationInMinutes: simulado.durationInMinutes || 0,
                subjectResults: simulado.results || []
            };

            const data = await handleRequest<any>(supabase.from('simulados').insert({
                id: simulado.id || crypto.randomUUID(),
                user_id: user.id,
                name: simulado.name,
                date: simulado.date,
                total_questions: simulado.totalQuestions,
                results: payloadResults
            }).select().single());

            if (!data) return null;

            return {
                id: data.id,
                name: data.name,
                date: data.date,
                totalQuestions: data.total_questions,
                results: simulado.results,
                durationInMinutes: simulado.durationInMinutes || 0
            } as any;
        },
        update: async (id: string, simulado: Simulado) => {
            const user = await getAuthUser();
            if (!user) throw new Error('Not authenticated');

            const payloadResults = {
                durationInMinutes: simulado.durationInMinutes || 0,
                subjectResults: simulado.results || []
            };

            return handleRequest(supabase.from('simulados').update({
                name: simulado.name,
                date: simulado.date,
                total_questions: simulado.totalQuestions,
                results: payloadResults
            }).eq('id', id).eq('user_id', user.id));
        },
        delete: async (id: string) => {
            const user = await getAuthUser();
            if (!user) return null;
            return handleRequest(supabase.from('simulados').delete().eq('id', id).eq('user_id', user.id));
        },
        deleteAll: async () => {
            const user = await getAuthUser();
            if (user) return handleRequest(supabase.from('simulados').delete().eq('user_id', user.id));
        },
        // Note: Simulados effectively embed subjects in JSON 'results', so we can't simple delete by subject_id column
        // Handling must be done application side or by updating the JSONB
    },

    // Scheduled Studies
    schedule: {
        list: async (range?: { from: string; before: string }): Promise<ScheduledStudy[]> => {
            const user = await getAuthUser();
            if (!user) return [];

            const baseColumns = 'id,date,subject_id,topic_id,activity_type,notes,duration_minutes,questions_done,questions_correct';
            const columnVariants = [
                `${baseColumns},questions_link,status`,
                `${baseColumns},status`,
                `${baseColumns},questions_link`,
                baseColumns
            ];
            let result: any = null;
            for (const columns of columnVariants) {
                result = await readSchedulePages((from, to) => {
                    let query = supabase.from('scheduled_studies').select(columns).eq('user_id', user.id);
                    if (range) query = query.gte('date', range.from).lt('date', range.before);
                    return query.order('date', { ascending: true }).order('id', { ascending: true }).range(from, to);
                });
                if (!result.error || !isMissingOptionalScheduleColumn(result.error)) break;
            }

            if (result.error) {
                console.error('Supabase schedule.list error:', JSON.stringify(result.error, null, 2));
                // Falha de leitura não equivale a cronograma vazio: preserve o cache atual.
                throw result.error;
            }

            return (result.data || []).map((i: any) => {
                const notesStr = i.notes || '';
                const cidMatch = notesStr.match(/\[cid:([^\]]+)\]/);
                const isGenCrono = notesStr.includes('[gen:crono]');

                return {
                    id: i.id,
                    date: i.date.split('T')[0],
                    subjectId: i.subject_id,
                    topicId: i.topic_id,
                    activityType: i.activity_type,
                    notes: i.notes,
                    durationInMinutes: i.duration_minutes,
                    questionsDone: i.questions_done,
                    questionsCorrect: i.questions_correct,
                    questionsLink: i.questions_link || undefined,
                    status: (i.status as 'planejado' | 'realizado') || 'planejado',
                    concursoId: cidMatch ? cidMatch[1] : undefined,
                    generatedByCronograma: isGenCrono ? true : undefined
                };
            });
        },
        create: async (item: Omit<ScheduledStudy, 'id'> & { id?: string }) => {
            const user = await getAuthUser();
            if (!user) throw new Error('Not authenticated');

            let formattedNotes = item.notes || '';
            if (item.concursoId && !formattedNotes.includes('[cid:')) {
                formattedNotes = `[cid:${item.concursoId}] ${formattedNotes}`.trim();
            }
            if (item.generatedByCronograma && !formattedNotes.includes('[gen:crono]')) {
                formattedNotes = `[gen:crono] ${formattedNotes}`.trim();
            }

            const dbPayload = {
                id: item.id || crypto.randomUUID(),
                user_id: user.id,
                date: item.date,
                subject_id: item.subjectId,
                topic_id: item.topicId || null,
                activity_type: item.activityType || null,
                notes: formattedNotes || null,
                duration_minutes: item.durationInMinutes || 0,
                questions_done: item.questionsDone || 0,
                questions_correct: item.questionsCorrect || 0,
                questions_link: item.questionsLink || null,
                status: (item as any).status || 'planejado'
            };

            let result = await supabase.from('scheduled_studies').insert(dbPayload).select().single();
            if (result.error && result.error.code === '42703') {
                // Coluna ausente -- retry sem questions_link e status
                const { questions_link, status: _s, ...payloadWithout } = dbPayload as any;
                result = await supabase.from('scheduled_studies').insert(payloadWithout).select().single();
            }

            const rData = result.error ? null : result.data;
            if (result.error) {
                console.error('Supabase schedule.create error:', JSON.stringify(result.error, null, 2));
                return {
                    id: dbPayload.id,
                    date: item.date,
                    subjectId: item.subjectId,
                    topicId: item.topicId,
                    activityType: item.activityType,
                    notes: formattedNotes,
                    durationInMinutes: item.durationInMinutes,
                    questionsDone: item.questionsDone,
                    questionsCorrect: item.questionsCorrect,
                    questionsLink: item.questionsLink,
                    status: 'planejado' as const,
                    concursoId: item.concursoId,
                    generatedByCronograma: item.generatedByCronograma
                } as ScheduledStudy;
            }

            return {
                id: rData.id,
                date: rData.date.split('T')[0],
                subjectId: rData.subject_id,
                topicId: rData.topic_id,
                activityType: rData.activity_type,
                notes: rData.notes,
                durationInMinutes: rData.duration_minutes,
                questionsDone: rData.questions_done,
                questionsCorrect: rData.questions_correct,
                questionsLink: rData.questions_link || undefined,
                status: (item as any).status || 'planejado',
                concursoId: item.concursoId,
                generatedByCronograma: item.generatedByCronograma
            } as ScheduledStudy;
        },
        update: async (id: string, updates: Partial<ScheduledStudy>) => {
            const user = await getAuthUser();
            if (!user) throw new Error('Not authenticated');

            const dbPayload: any = {};
            if (updates.subjectId) dbPayload.subject_id = updates.subjectId;
            if ('topicId' in updates) dbPayload.topic_id = updates.topicId ?? null;
            if (updates.activityType) dbPayload.activity_type = updates.activityType;
            if (updates.notes !== undefined) {
                let notes = updates.notes || '';
                if (updates.concursoId && !notes.includes('[cid:')) {
                    notes = `[cid:${updates.concursoId}] ${notes}`.trim();
                }
                if (updates.generatedByCronograma && !notes.includes('[gen:crono]')) {
                    notes = `[gen:crono] ${notes}`.trim();
                }
                dbPayload.notes = notes || null;
            }
            if (updates.durationInMinutes !== undefined) dbPayload.duration_minutes = updates.durationInMinutes;
            if (updates.questionsDone !== undefined) dbPayload.questions_done = updates.questionsDone;
            if (updates.questionsCorrect !== undefined) dbPayload.questions_correct = updates.questionsCorrect;
            if (updates.date) dbPayload.date = updates.date;
            // Persistir status no banco para sincronização cross-device
            if (updates.status !== undefined) dbPayload.status = updates.status;
            // Sempre inclui questionsLink no payload: null limpa o campo, string salva o valor
            if ('questionsLink' in updates) {
                dbPayload.questions_link = updates.questionsLink ?? null;
            }

            let result = await supabase.from('scheduled_studies').update(dbPayload).eq('id', id).eq('user_id', user.id);
            if (result.error && result.error.code === '42703') {
                const { questions_link, status: _s, ...payloadWithout } = dbPayload;
                result = await supabase.from('scheduled_studies').update(payloadWithout).eq('id', id).eq('user_id', user.id);
            }
            return handleRequest(Promise.resolve(result));
        },
        delete: async (id: string) => {
            await api.schedule.deleteBatch([id]);
        },
        deleteBySubject: async (subjectId: string) => {
            const user = await getAuthUser();
            if (!user) return null;
            return handleRequest(supabase.from('scheduled_studies').delete().eq('subject_id', subjectId).eq('user_id', user.id));
        },
        deleteAll: async () => {
            const user = await getAuthUser();
            if (user) return handleRequest(supabase.from('scheduled_studies').delete().eq('user_id', user.id));
        },
        createBatch: async (items: (Omit<ScheduledStudy, 'id'> & { id?: string })[], { atomic = false } = {}) => {
            if (items.length === 0) return;
            const user = await getAuthUser();
            if (!user) throw new Error('Not authenticated');

            const dbPayloads = items.map(item => {
                let formattedNotes = item.notes || '';
                if (item.concursoId && !formattedNotes.includes('[cid:')) {
                    formattedNotes = `[cid:${item.concursoId}] ${formattedNotes}`.trim();
                }
                if (item.generatedByCronograma && !formattedNotes.includes('[gen:crono]')) {
                    formattedNotes = `[gen:crono] ${formattedNotes}`.trim();
                }

                return {
                    id: item.id || crypto.randomUUID(),
                    user_id: user.id,
                    date: item.date,
                    subject_id: item.subjectId,
                    topic_id: item.topicId || null,
                    activity_type: item.activityType || null,
                    notes: formattedNotes || null,
                    duration_minutes: item.durationInMinutes || 0,
                    questions_done: item.questionsDone || 0,
                    questions_correct: item.questionsCorrect || 0,
                    questions_link: item.questionsLink || null,
                    status: (item as any).status || 'planejado'
                };
            });

            const chunkSize = atomic ? dbPayloads.length : 50;

            for (let i = 0; i < dbPayloads.length; i += chunkSize) {
                const chunk = dbPayloads.slice(i, i + chunkSize);
                let result = await supabase.from('scheduled_studies').upsert(chunk, { onConflict: 'id', ignoreDuplicates: true });
                if (result.error && ['42703', 'PGRST204'].includes(result.error.code)) {
                    const payloadsWithout = chunk.map(({ questions_link, status: _s, ...rest }) => rest);
                    result = await supabase.from('scheduled_studies').upsert(payloadsWithout, { onConflict: 'id', ignoreDuplicates: true });
                }
                if (result.error) throw result.error;
            }
        },
        deleteBatch: async (ids: string[], { pendingOnly = false } = {}) => {
            if (ids.length === 0) return;
            const user = await getAuthUser();
            if (!user) throw new Error('Not authenticated');
            const chunkSize = 50;
            const uniqueIds = [...new Set(ids)];
            const chunks: string[][] = [];
            for (let i = 0; i < uniqueIds.length; i += chunkSize) chunks.push(uniqueIds.slice(i, i + chunkSize));
            await Promise.all(chunks.map(async chunk => {
                let deletion = supabase.from('scheduled_studies').delete().in('id', chunk).eq('user_id', user.id);
                if (pendingOnly) deletion = deletion.or('status.neq.realizado,status.is.null');
                const deleted = await handleRequest<{ id: string }[]>(deletion.select('id'));
                const deletedIds = new Set((deleted || []).map(row => row.id));
                const unconfirmedIds = chunk.filter(id => !deletedIds.has(id));
                if (!unconfirmedIds.length) return;
                let remainingQuery = supabase.from('scheduled_studies')
                    .select('id').eq('user_id', user.id).in('id', unconfirmedIds);
                if (pendingOnly) remainingQuery = remainingQuery.or('status.neq.realizado,status.is.null');
                const remaining = await handleRequest<{ id: string }[]>(remainingQuery.limit(1));
                if (remaining?.length) throw new Error('O Supabase não permitiu excluir todas as atividades do Planner.');
            }));
        },
        purgeUncompletedByConcurso: async (concursoId?: string, subjectIds: string[] = []) => {
            const user = await getAuthUser();
            if (!user) return null;
            try {
                let query = supabase.from('scheduled_studies')
                    .select('id,activity_type,notes,status,subject_id')
                    .eq('user_id', user.id)
                    .neq('status', 'realizado');

                if (subjectIds.length > 0) {
                    query = query.in('subject_id', subjectIds);
                }

                let { data, error }: any = await query;
                if (error && error.code === '42703') {
                    const retry: any = await supabase.from('scheduled_studies')
                        .select('id,activity_type,notes,subject_id')
                        .eq('user_id', user.id);
                    data = retry.data;
                    error = retry.error;
                }

                if (error || !data) return null;

                const idsToDelete = data
                    .filter((item: any) => {
                        const act = (item.activity_type || '').toLowerCase();
                        const nts = (item.notes || '').toLowerCase();
                        const isRev = act.includes('revisão') || act.includes('revisao') || nts.includes('revisão') || nts.includes('revisao') || nts.includes('[groupid:rev_') || (item.id && item.id.split('-')[3]?.startsWith('400'));
                        return !isRev;
                    })
                    .map((item: any) => item.id);

                if (idsToDelete.length > 0) {
                    const chunkSize = 50;
                    const chunks: string[][] = [];
                    for (let i = 0; i < idsToDelete.length; i += chunkSize) {
                        chunks.push(idsToDelete.slice(i, i + chunkSize));
                    }
                    await Promise.all(
                        chunks.map(chunk =>
                            supabase.from('scheduled_studies').delete().in('id', chunk).eq('user_id', user.id)
                        )
                    );
                }
                return idsToDelete;
            } catch (e) {
                console.error('Error in purgeUncompletedByConcurso:', e);
                return null;
            }
        },
    },

    // Daily Goals
    dailyGoals: {
        list: async () => {
            const user = await getAuthUser();
            if (!user) return [];
            // Limita ao mes atual + mes anterior para reduzir egress do Supabase
            const twoMonthsAgo = new Date();
            twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);
            const dateLimit = twoMonthsAgo.toISOString().split('T')[0];
            const data = await handleRequest<any[]>(supabase.from('daily_goals').select('date,questions_target').eq('user_id', user.id).gte('date', dateLimit).order('date', { ascending: false }));
            return (data || []).map((g: any) => ({
                date: g.date,
                questionsTarget: g.questions_target
            }));
        },
        upsert: async (goal: DailyGoal) => {
            const user = await getAuthUser();
            if (!user) throw new Error('Not authenticated');

            return handleRequest(supabase.from('daily_goals').upsert({
                user_id: user.id,
                date: goal.date,
                questions_target: goal.questionsTarget
            }, { onConflict: 'user_id, date' }));
        },
        deleteAll: async () => {
            const user = await getAuthUser();
            if (user) return handleRequest(supabase.from('daily_goals').delete().eq('user_id', user.id));
        }
    },

    // Habitos
    habits: {
        list: async () => {
            const user = await getAuthUser();
            if (!user) return [];
            return handleRequest<any[]>(supabase.from('habits').select('id, name, created_at').eq('user_id', user.id).order('created_at', { ascending: true }));
        },
        upsert: async (habit: any) => {
            const user = await getAuthUser();
            if (!user) return null;

            const dbPayload = {
                id: (habit.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(habit.id)) ? habit.id : undefined,
                user_id: user.id,
                name: habit.name
            };
            return handleRequest<any>(supabase.from('habits').upsert(dbPayload).select().single());
        },
        delete: async (id: string) => {
            const user = await getAuthUser();
            if (!user) return null;
            return handleRequest(supabase.from('habits').delete().eq('id', id).eq('user_id', user.id));
        },

        getLogs: async (dateStr: string) => {
            const user = await getAuthUser();
            if (!user) return [];
            return handleRequest<any[]>(supabase.from('habit_logs').select('habit_id, logged_date').eq('user_id', user.id).eq('logged_date', dateStr));
        },
        getAllLogs: async () => {
            const user = await getAuthUser();
            if (!user) return [];
            // Limita aos ultimos 180 dias (suficiente para streaks e graficos de habitos)
            const sixMonthsAgo = new Date();
            sixMonthsAgo.setDate(sixMonthsAgo.getDate() - 180);
            const dateLimit = sixMonthsAgo.toISOString().split('T')[0];
            return handleRequest<any[]>(supabase.from('habit_logs').select('habit_id, logged_date').eq('user_id', user.id).gte('logged_date', dateLimit));
        },
        toggleLog: async (habitId: string, dateStr: string, isCompleted: boolean) => {
            const user = await getAuthUser();
            if (!user) return null;
            if (isCompleted) {
                return handleRequest(supabase.from('habit_logs').upsert({ user_id: user.id, habit_id: habitId, logged_date: dateStr }));
            } else {
                return handleRequest(supabase.from('habit_logs').delete().eq('user_id', user.id).eq('habit_id', habitId).eq('logged_date', dateStr));
            }
        }
    },

    // Logs
    logs: {
        list: async () => {
            const user = await getAuthUser();
            if (!user) return [];
            return handleRequest<LogEntry[]>(supabase.from('logs').select('id, message, type, timestamp').eq('user_id', user.id).order('timestamp', { ascending: false }).limit(50));
        },
        create: async (log: LogEntry) => {
            const user = await getAuthUser();
            if (!user) return null; // Silent fail if no user

            return handleRequest(supabase.from('logs').insert({
                user_id: user.id,
                message: log.message,
                type: log.type
            }));
        },
        clear: async () => {
            const user = await getAuthUser();
            if (!user) return;
            return handleRequest(supabase.from('logs').delete().eq('user_id', user.id));
        }
    },

    // Study Plan Tasks (Tarefas do Plano de Estudos)
    studyPlanTasks: {
        list: async () => {
            const user = await getAuthUser();
            if (!user) return [];
            try {
                const { data, error } = await supabase
                    .from('study_plan_tasks')
                    .select('id, subject_id, subject_name, topic_id, topic_name, done, date, concurso_id')
                    .eq('user_id', user.id);
                if (error) {
                    if (error.code === '42P01') {
                        // Tabela não existe ainda no Supabase (migração pendente)
                        console.warn('Tabela study_plan_tasks não encontrada no Supabase. Execute a migração migration_study_plan_tasks.sql');
                        return [];
                    }
                    console.error('Supabase studyPlanTasks.list error:', error);
                    return [];
                }
                return (data || []).map((t: any) => ({
                    id: t.id,
                    subjectId: t.subject_id,
                    subjectName: t.subject_name,
                    topicId: t.topic_id || undefined,
                    topicName: t.topic_name || undefined,
                    done: t.done,
                    date: t.date,
                    concursoId: t.concurso_id || undefined
                }));
            } catch (err) {
                console.error('Failed to list study plan tasks:', err);
                return [];
            }
        },
        upsertBatch: async (tasks: any[]) => {
            if (!tasks || tasks.length === 0) return;
            const user = await getAuthUser();
            if (!user) return;
            const payloads = tasks.map(t => ({
                id: t.id,
                user_id: user.id,
                subject_id: t.subjectId,
                subject_name: t.subjectName,
                topic_id: t.topicId || null,
                topic_name: t.topicName || null,
                done: t.done,
                date: t.date,
                concurso_id: t.concursoId || null,
                updated_at: new Date().toISOString()
            }));
            try {
                const { error } = await supabase.from('study_plan_tasks').upsert(payloads, { onConflict: 'id' });
                if (error && error.code !== '42P01') {
                    console.error('Supabase studyPlanTasks.upsertBatch error:', error);
                }
            } catch (err) {
                console.error('Failed to upsert study plan tasks batch:', err);
            }
        },
        deleteBatch: async (ids: string[]) => {
            if (!ids || ids.length === 0) return;
            const user = await getAuthUser();
            if (!user) return;
            try {
                const { error } = await supabase.from('study_plan_tasks').delete().in('id', ids).eq('user_id', user.id);
                if (error && error.code !== '42P01') {
                    console.error('Supabase studyPlanTasks.deleteBatch error:', error);
                }
            } catch (err) {
                console.error('Failed to delete study plan tasks batch:', err);
            }
        }
    }
};

