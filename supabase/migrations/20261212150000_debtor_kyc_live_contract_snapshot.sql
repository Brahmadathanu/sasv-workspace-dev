-- Debtor KYC: repository snapshot of the definitions deployed through the Supabase SQL Editor on 2026-12-12.
-- Captured with pg_get_functiondef from project qhmoqtxpeasamtlxaoak and re-verified against the live catalogue on 2026-12-12
-- (function bodies are byte-identical to prosrc once the live CR characters are removed; this file uses LF line endings).
--
-- PRODUCTION ALREADY HOLDS THESE DEFINITIONS and this ACL. Against production this file is a no-op (identical bodies, the 11-argument
-- overload is already gone, grants already in place): do NOT replay it there; reconcile history with
-- `supabase migration repair --status applied 20261212150000`.
-- Against a fresh database or one at the previous repository baseline it reproduces the deployed contract: it retires the 11-argument
-- register, creates the 16-argument register, reproduces its execution ACL (authenticated only; PUBLIC, anon and service_role revoked)
-- and leaves the ACL of app_private.ei_has_capability(text,text) untouched (CREATE OR REPLACE preserves it).

CREATE OR REPLACE FUNCTION app_private.ei_has_capability(p_target text, p_mode text DEFAULT 'view'::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$

    WITH access_flags AS (
        SELECT

            COALESCE(
                public.app_has_permission(
                    'module:executive-mis-dashboard',
                    'view'
                ), false
            )
            OR COALESCE(
                public.app_has_permission(
                    'module:executive-mis-dashboard',
                    'edit'
                ), false
            ) AS ei_entry,

            COALESCE(
                public.app_has_permission(
                    'module:debtor-kyc',
                    'view'
                ), false
            )
            OR COALESCE(
                public.app_has_permission(
                    'module:debtor-kyc',
                    'edit'
                ), false
            ) AS kyc_entry,

            COALESCE(
                public.app_has_permission(
                    'module:debtor-kyc',
                    'edit'
                ), false
            ) AS kyc_edit,

            CASE
                WHEN p_target IS NULL THEN false
                ELSE
                    COALESCE(
                        public.app_has_permission(
                            p_target, p_mode
                        ), false
                    )
                    OR (
                        p_mode = 'view'
                        AND COALESCE(
                            public.app_has_permission(
                                p_target, 'edit'
                            ), false
                        )
                    )
            END AS target_allowed
    )

    SELECT COALESCE(

        auth.uid() IS NOT NULL

        AND COALESCE(
            auth.jwt()->>'is_anonymous',
            'false'
        ) <> 'true'

        AND p_mode IN ('view', 'edit')

        AND CASE

            -- EI entry is independent of KYC entry.
            WHEN p_target IS NULL
                THEN ei_entry

            -- KYC may be accessed through either module.
            WHEN p_target = 'role:ei-debtor-kyc'
                THEN
                    (ei_entry AND target_allowed)
                    OR CASE
                        WHEN p_mode = 'edit'
                            THEN kyc_edit
                        ELSE kyc_entry
                    END

            -- Specialist permissions remain independently
            -- assignable and require an authorized entry.
            WHEN p_target IN (
                'role:ei-debtor-lifecycle',
                'role:ei-debtor-master',
                'role:ei-debtor-identity',
                'role:ei-debtor-commercial',
                'role:ei-debtor-audit'
            )
                THEN
                    (ei_entry OR kyc_entry)
                    AND target_allowed

            -- All other EI permissions retain their
            -- existing EI entry requirement.
            ELSE
                ei_entry AND target_allowed

        END,

        false

    )

    FROM access_flags;

$function$;

-- Retire the previous 11-argument signature so exactly one canonical register remains (no CASCADE: any dependent must fail loudly).
DROP FUNCTION IF EXISTS public.ei_debtor_register_page(text,integer,integer,text,integer,integer,bigint,bigint,bigint,text,bigint);

CREATE OR REPLACE FUNCTION public.ei_debtor_register_page(p_search text DEFAULT ''::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_sort text DEFAULT 'name_asc'::text, p_region_id integer DEFAULT NULL::integer, p_godown_id integer DEFAULT NULL::integer, p_district_id bigint DEFAULT NULL::bigint, p_area_id bigint DEFAULT NULL::bigint, p_type_id bigint DEFAULT NULL::bigint, p_partition text DEFAULT 'all'::text, p_state_id bigint DEFAULT NULL::bigint, p_lifecycle text DEFAULT 'all'::text, p_verification text DEFAULT 'all'::text, p_completeness text DEFAULT 'all'::text, p_missing_fields text[] DEFAULT '{}'::text[], p_missing_mode text DEFAULT 'any'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$

DECLARE
    v_result jsonb;

    v_finance boolean :=
        app_private.ei_has_capability(
            'role:ei-lens-finance'
        );

    v_allowed_fields text[] := ARRAY[
        'region',
        'godown',
        'state',
        'district',
        'area',
        'debtor_type',
        'business_name',
        'contact_person',
        'phone',
        'alternate_phone',
        'email',
        'address',
        'postal_code',
        'gstin'
    ];

BEGIN

    -- Existing authorization boundary.

    PERFORM app_private.ei_debtor_require(
        'role:ei-debtor-kyc', 'view'
    );

    PERFORM app_private.ei_debtor_page_check(
        p_limit, p_offset, 200
    );

    -- Validate requested filters.

    IF p_sort IS NULL OR p_sort NOT IN (
        'name_asc', 'name_desc',
        'balance_asc', 'balance_desc',
        'completeness_asc', 'completeness_desc',
        'updated_asc', 'updated_desc'
    ) THEN
        RAISE EXCEPTION 'Invalid sort'
            USING ERRCODE = '22023';
    END IF;

    IF NOT v_finance
        AND p_sort IN ('balance_asc', 'balance_desc')
    THEN
        RAISE EXCEPTION
            'Finance permission required for balance sorting'
            USING ERRCODE = '42501';
    END IF;

    IF p_partition IS NULL OR p_partition NOT IN (
        'all', 'classified', 'unclassified'
    ) THEN
        RAISE EXCEPTION 'Invalid partition'
            USING ERRCODE = '22023';
    END IF;

    IF p_lifecycle IS NULL OR p_lifecycle NOT IN (
        'all', 'ACTIVE', 'DRAFT', 'INACTIVE',
        'NO_PROFILE', 'UNMAPPED', 'PENDING'
    ) THEN
        RAISE EXCEPTION 'Invalid lifecycle filter'
            USING ERRCODE = '22023';
    END IF;

    IF p_verification IS NULL
        OR p_verification NOT IN (
            'all', 'VERIFIED', 'UNVERIFIED',
            'REVIEW', 'NONE'
        )
    THEN
        RAISE EXCEPTION 'Invalid verification filter'
            USING ERRCODE = '22023';
    END IF;

    IF p_completeness IS NULL
        OR p_completeness NOT IN (
            'all', 'complete', 'incomplete'
        )
    THEN
        RAISE EXCEPTION 'Invalid completeness filter'
            USING ERRCODE = '22023';
    END IF;

    IF p_missing_mode IS NULL
        OR p_missing_mode NOT IN ('any', 'all')
    THEN
        RAISE EXCEPTION 'Invalid missing-field mode'
            USING ERRCODE = '22023';
    END IF;

    IF p_missing_fields IS NULL
        OR array_position(p_missing_fields, NULL) IS NOT NULL
        OR NOT (p_missing_fields <@ v_allowed_fields)
    THEN
        RAISE EXCEPTION 'Unknown missing-field selector'
            USING ERRCODE = '22023';
    END IF;

    -- Retain existing governed Finance projection.

    WITH outstanding AS MATERIALIZED (
        SELECT
            COALESCE(d.debtor_id, matched.debtor_id)
                AS debtor_id,
            lower(btrim(d.party_name)) AS party_key,
            d.party_name,
            d.report_date,
            d.bill_count,
            d.signed_outstanding_tally_value,
            d.kyc_status
        FROM public.v_mis_finance_outstanding_party_summary d
        LEFT JOIN public.ei_debtor_alias matched
            ON matched.party_key =
                lower(btrim(d.party_name))
        WHERE v_finance
          AND d.group_name = 'Sundry Debtors'
    ),

    registered AS (
        SELECT
            a.debtor_id,
            MAX(o.report_date) AS report_date,
            SUM(o.bill_count)::bigint AS bill_count,
            COALESCE(
                SUM(o.signed_outstanding_tally_value), 0
            ) AS signed_amount
        FROM public.ei_debtor_alias a
        JOIN outstanding o
            ON o.party_key = a.party_key
           AND a.is_active
        GROUP BY a.debtor_id
    ),

    candidates AS (

        SELECT
            e.id AS debtor_id,
            e.ledger_name,
            lower(btrim(e.ledger_name)) AS party_key,
            r.report_date,

            CASE WHEN v_finance
                THEN COALESCE(r.bill_count, 0)
            END AS bill_count,

            CASE WHEN v_finance
                THEN COALESCE(r.signed_amount, 0)
            END AS signed_amount,

            app_private.ei_debtor_effective_status(
                k.lifecycle_status, c.is_valid
            ) AS kyc_status,

            c.region_id,
            c.godown_id,
            c.district_id,
            c.area_id,
            c.type_id,
            c.state_id,
            c.state_name,

            COALESCE(
                NULLIF(btrim(k.business_name), ''),
                e.ledger_name
            ) AS display_name,

            COALESCE(
                k.lifecycle_status, 'NO_PROFILE'
            ) AS lifecycle_status,

            COALESCE(
                k.verification_status, 'NONE'
            ) AS verification_status,

            k.debtor_id IS NOT NULL AS has_profile,

            COALESCE(c.is_valid, false)
                AS classification_valid,

            GREATEST(k.updated_at, c.updated_at)
                AS updated_at,

            array_remove(ARRAY[
                CASE WHEN c.region_id IS NULL
                    THEN 'region' END,
                CASE WHEN c.godown_id IS NULL
                    THEN 'godown' END,
                CASE WHEN c.state_id IS NULL
                    THEN 'state' END,
                CASE WHEN c.district_id IS NULL
                    THEN 'district' END,
                CASE WHEN c.area_id IS NULL
                    THEN 'area' END,
                CASE WHEN c.type_id IS NULL
                    THEN 'debtor_type' END
            ]::text[], NULL) AS missing_mandatory,

            array_remove(ARRAY[
                CASE WHEN NULLIF(btrim(k.business_name), '')
                    IS NULL THEN 'business_name' END,
                CASE WHEN NULLIF(btrim(k.contact_person), '')
                    IS NULL THEN 'contact_person' END,
                CASE WHEN NULLIF(btrim(k.phone), '')
                    IS NULL THEN 'phone' END,
                CASE WHEN NULLIF(btrim(k.alternate_phone), '')
                    IS NULL THEN 'alternate_phone' END,
                CASE WHEN NULLIF(btrim(k.email), '')
                    IS NULL THEN 'email' END,
                CASE WHEN NULLIF(btrim(k.address_line_1), '')
                    IS NULL THEN 'address' END,
                CASE WHEN NULLIF(btrim(k.postal_code), '')
                    IS NULL THEN 'postal_code' END,
                CASE WHEN NULLIF(btrim(k.gstin), '')
                    IS NULL THEN 'gstin' END
            ]::text[], NULL) AS missing_optional

        FROM public.ei_debtor e

        LEFT JOIN registered r
            ON r.debtor_id = e.id

        LEFT JOIN app_private.ei_debtor_classification_effective c
            ON c.debtor_id = e.id

        LEFT JOIN public.ei_debtor_kyc k
            ON k.debtor_id = e.id

        UNION ALL

        -- Finance-derived unmapped identities.
        -- Available only when Finance permission exists.

        SELECT
            NULL::bigint,
            MIN(o.party_name),
            o.party_key,
            MAX(o.report_date),
            SUM(o.bill_count)::bigint,
            COALESCE(
                SUM(o.signed_outstanding_tally_value), 0
            ),
            'UNMAPPED',
            NULL, NULL, NULL, NULL, NULL, NULL, NULL,
            MIN(o.party_name),
            'UNMAPPED',
            'NONE',
            false,
            false,
            NULL::timestamptz,
            ARRAY[
                'region', 'godown', 'state',
                'district', 'area', 'debtor_type'
            ]::text[],
            ARRAY[
                'business_name', 'contact_person',
                'phone', 'alternate_phone', 'email',
                'address', 'postal_code', 'gstin'
            ]::text[]

        FROM outstanding o
        WHERE o.debtor_id IS NULL
          AND NULLIF(o.party_key, '') IS NOT NULL
        GROUP BY o.party_key
    ),

    enriched AS MATERIALIZED (
        SELECT
            c.*,

            c.missing_mandatory || c.missing_optional
                AS missing_fields,

            cardinality(c.missing_mandatory)
                AS missing_mandatory_count,

            cardinality(c.missing_optional)
                AS missing_optional_count,

            ROUND(
                (
                    6 - cardinality(c.missing_mandatory)
                ) * 100.0 / 6,
                2
            ) AS classification_completion_pct

        FROM candidates c
    ),

    scoped AS MATERIALIZED (

        SELECT *
        FROM enriched e

        WHERE (
            e.ledger_name ILIKE
                '%' || COALESCE(btrim(p_search), '') || '%'

            OR e.display_name ILIKE
                '%' || COALESCE(btrim(p_search), '') || '%'

            OR EXISTS (
                SELECT 1
                FROM public.ei_debtor_alias a
                WHERE a.debtor_id = e.debtor_id
                  AND a.source_name ILIKE
                    '%' || COALESCE(btrim(p_search), '') || '%'
            )
        )

        -- Geographical filtering applies to drafts too.

        AND (p_region_id IS NULL
             OR e.region_id = p_region_id)

        AND (p_godown_id IS NULL
             OR e.godown_id = p_godown_id)

        AND (p_state_id IS NULL
             OR e.state_id = p_state_id)

        AND (p_district_id IS NULL
             OR e.district_id = p_district_id)

        AND (p_area_id IS NULL
             OR e.area_id = p_area_id)

        AND (p_type_id IS NULL
             OR e.type_id = p_type_id)

        AND (
            p_partition = 'all'
            OR (
                p_partition = 'classified'
                AND e.kyc_status = 'ACTIVE'
            )
            OR (
                p_partition = 'unclassified'
                AND e.kyc_status <> 'ACTIVE'
            )
        )

        AND (
            p_lifecycle = 'all'
            OR e.lifecycle_status = p_lifecycle
            OR (
                p_lifecycle = 'PENDING'
                AND e.debtor_id IS NOT NULL
                AND (
                    e.kyc_status <> 'ACTIVE'
                    OR e.verification_status <> 'VERIFIED'
                )
                AND e.lifecycle_status <> 'INACTIVE'
            )
        )

        AND (
            p_verification = 'all'
            OR e.verification_status = p_verification
        )

        AND (
            p_completeness = 'all'
            OR (
                p_completeness = 'complete'
                AND e.classification_valid
            )
            OR (
                p_completeness = 'incomplete'
                AND NOT e.classification_valid
            )
        )

        AND (
            cardinality(p_missing_fields) = 0
            OR (
                p_missing_mode = 'any'
                AND e.missing_fields && p_missing_fields
            )
            OR (
                p_missing_mode = 'all'
                AND e.missing_fields @> p_missing_fields
            )
        )
    ),

    ordered AS (

        SELECT
            scoped.*,

            row_number() OVER (
                ORDER BY

                    CASE WHEN p_sort = 'name_desc'
                        THEN party_key
                    END DESC,

                    CASE WHEN p_sort = 'balance_asc'
                        THEN abs(signed_amount)
                    END ASC NULLS LAST,

                    CASE WHEN p_sort = 'balance_desc'
                        THEN abs(signed_amount)
                    END DESC NULLS LAST,

                    CASE WHEN p_sort = 'completeness_asc'
                        THEN classification_completion_pct
                    END ASC NULLS LAST,

                    CASE WHEN p_sort = 'completeness_desc'
                        THEN classification_completion_pct
                    END DESC NULLS LAST,

                    CASE WHEN p_sort = 'updated_asc'
                        THEN updated_at
                    END ASC NULLS LAST,

                    CASE WHEN p_sort = 'updated_desc'
                        THEN updated_at
                    END DESC NULLS LAST,

                    party_key,
                    debtor_id
            ) AS sort_position

        FROM scoped
    ),

    page AS (
        SELECT *
        FROM ordered
        ORDER BY sort_position
        LIMIT p_limit
        OFFSET p_offset
    ),

    summary AS (

        SELECT

            COUNT(*) FILTER (
                WHERE debtor_id IS NOT NULL
            ) AS registered,

            COUNT(*) FILTER (
                WHERE lifecycle_status = 'ACTIVE'
                  AND classification_valid
                  AND verification_status = 'VERIFIED'
            ) AS active_verified,

            COUNT(*) FILTER (
                WHERE debtor_id IS NOT NULL
                  AND lifecycle_status <> 'INACTIVE'
                  AND (
                      kyc_status <> 'ACTIVE'
                      OR verification_status <> 'VERIFIED'
                  )
            ) AS pending,

            COUNT(*) FILTER (
                WHERE lifecycle_status = 'DRAFT'
            ) AS draft,

            COUNT(*) FILTER (
                WHERE verification_status = 'REVIEW'
            ) AS review,

            COUNT(*) FILTER (
                WHERE lifecycle_status = 'NO_PROFILE'
            ) AS no_profile,

            COUNT(*) FILTER (
                WHERE lifecycle_status = 'INACTIVE'
            ) AS inactive,

            COUNT(*) FILTER (
                WHERE lifecycle_status = 'ACTIVE'
                  AND NOT classification_valid
            ) AS invalid_active,

            COUNT(*) FILTER (
                WHERE NOT classification_valid
                  AND debtor_id IS NOT NULL
            ) AS incomplete_classification,

            COUNT(*) FILTER (
                WHERE lifecycle_status = 'UNMAPPED'
            ) AS unmapped

        FROM enriched
    )

    SELECT jsonb_build_object(

        'total_rows',
            (SELECT COUNT(*) FROM scoped),

        'rows',
            COALESCE(
                (
                    SELECT jsonb_agg(
                        to_jsonb(page) - 'sort_position'
                        ORDER BY sort_position
                    )
                    FROM page
                ),
                '[]'::jsonb
            ),

        'summary',
            (SELECT to_jsonb(s) FROM summary s),

        'filtered_summary',
            (
                SELECT jsonb_build_object(
                    'total', COUNT(*),
                    'classification_valid',
                        COUNT(*) FILTER (
                            WHERE classification_valid
                        ),
                    'classification_incomplete',
                        COUNT(*) FILTER (
                            WHERE NOT classification_valid
                        ),
                    'draft',
                        COUNT(*) FILTER (
                            WHERE lifecycle_status = 'DRAFT'
                        ),
                    'no_profile',
                        COUNT(*) FILTER (
                            WHERE lifecycle_status = 'NO_PROFILE'
                        )
                )
                FROM scoped
            ),

        'permissions',
            jsonb_build_object(
                'finance', v_finance,
                'edit',
                    app_private.ei_has_capability(
                        'role:ei-debtor-kyc', 'edit'
                    ),
                'lifecycle',
                    app_private.ei_has_capability(
                        'role:ei-debtor-kyc', 'edit'
                    )
                    AND app_private.ei_has_capability(
                        'role:ei-debtor-lifecycle', 'edit'
                    )
            )

    ) INTO v_result;

    RETURN v_result;

END;
$function$;

REVOKE ALL ON FUNCTION public.ei_debtor_register_page(text,integer,integer,text,integer,integer,bigint,bigint,bigint,text,bigint,text,text,text,text[],text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.ei_debtor_register_page(text,integer,integer,text,integer,integer,bigint,bigint,bigint,text,bigint,text,text,text,text[],text) TO authenticated;

NOTIFY pgrst, 'reload schema';
