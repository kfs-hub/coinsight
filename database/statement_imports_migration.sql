-- =============================================================================
-- CoinSight — Bank Accounts, Statement Imports & Safe Rollback Migration
-- Non-destructive, idempotent schema extension with strict Supabase RLS
-- =============================================================================

-- 1. TABLE: public.bank_accounts
CREATE TABLE IF NOT EXISTS public.bank_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    bank_id TEXT NOT NULL,
    bank_name TEXT NOT NULL,
    account_nickname TEXT,
    masked_account_number TEXT,
    account_type TEXT NOT NULL DEFAULT 'savings' CHECK (
        account_type IN ('savings', 'current', 'business', 'credit_card', 'wallet', 'other')
    ),
    currency TEXT NOT NULL DEFAULT 'INR',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bank_accounts_user_id ON public.bank_accounts(user_id);

ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bank_accounts' AND policyname = 'Users can view their own bank accounts') THEN
        CREATE POLICY "Users can view their own bank accounts"
            ON public.bank_accounts FOR SELECT TO authenticated
            USING ((select auth.uid()) = user_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bank_accounts' AND policyname = 'Users can insert their own bank accounts') THEN
        CREATE POLICY "Users can insert their own bank accounts"
            ON public.bank_accounts FOR INSERT TO authenticated
            WITH CHECK ((select auth.uid()) = user_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bank_accounts' AND policyname = 'Users can update their own bank accounts') THEN
        CREATE POLICY "Users can update their own bank accounts"
            ON public.bank_accounts FOR UPDATE TO authenticated
            USING ((select auth.uid()) = user_id)
            WITH CHECK ((select auth.uid()) = user_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bank_accounts' AND policyname = 'Users can delete their own bank accounts') THEN
        CREATE POLICY "Users can delete their own bank accounts"
            ON public.bank_accounts FOR DELETE TO authenticated
            USING ((select auth.uid()) = user_id);
    END IF;
END $$;

-- 2. TABLE: public.statement_imports
CREATE TABLE IF NOT EXISTS public.statement_imports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    bank_account_id UUID REFERENCES public.bank_accounts(id) ON DELETE SET NULL,
    sanitized_file_name TEXT NOT NULL,
    file_hash TEXT NOT NULL,
    bank_id TEXT NOT NULL,
    bank_name TEXT NOT NULL,
    account_type TEXT NOT NULL DEFAULT 'savings',
    statement_start_date DATE,
    statement_end_date DATE,
    opening_balance NUMERIC(12, 2),
    closing_balance NUMERIC(12, 2),
    total_debits NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_credits NUMERIC(12, 2) NOT NULL DEFAULT 0,
    extracted_count INTEGER NOT NULL DEFAULT 0,
    imported_count INTEGER NOT NULL DEFAULT 0,
    skipped_duplicate_count INTEGER NOT NULL DEFAULT 0,
    parser_name TEXT NOT NULL,
    parser_version TEXT NOT NULL,
    validation_status TEXT NOT NULL DEFAULT 'unverified',
    import_status TEXT NOT NULL DEFAULT 'completed' CHECK (
        import_status IN ('completed', 'rolled_back', 'failed', 'cancelled')
    ),
    diagnostics JSONB DEFAULT '{}'::jsonb NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    completed_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_statement_imports_user_created ON public.statement_imports(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_statement_imports_user_hash ON public.statement_imports(user_id, file_hash);
CREATE INDEX IF NOT EXISTS idx_statement_imports_bank_account ON public.statement_imports(bank_account_id);

ALTER TABLE public.statement_imports ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'statement_imports' AND policyname = 'Users can view their own statement imports') THEN
        CREATE POLICY "Users can view their own statement imports"
            ON public.statement_imports FOR SELECT TO authenticated
            USING ((select auth.uid()) = user_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'statement_imports' AND policyname = 'Users can insert their own statement imports') THEN
        CREATE POLICY "Users can insert their own statement imports"
            ON public.statement_imports FOR INSERT TO authenticated
            WITH CHECK ((select auth.uid()) = user_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'statement_imports' AND policyname = 'Users can update their own statement imports') THEN
        CREATE POLICY "Users can update their own statement imports"
            ON public.statement_imports FOR UPDATE TO authenticated
            USING ((select auth.uid()) = user_id)
            WITH CHECK ((select auth.uid()) = user_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'statement_imports' AND policyname = 'Users can delete their own statement imports') THEN
        CREATE POLICY "Users can delete their own statement imports"
            ON public.statement_imports FOR DELETE TO authenticated
            USING ((select auth.uid()) = user_id);
    END IF;
END $$;

-- 3. EXTEND TABLE: public.transactions (non-destructive nullable columns)
ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS statement_import_id UUID REFERENCES public.statement_imports(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS bank_account_id UUID REFERENCES public.bank_accounts(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS value_date DATE,
    ADD COLUMN IF NOT EXISTS reference_number TEXT,
    ADD COLUMN IF NOT EXISTS original_description TEXT,
    ADD COLUMN IF NOT EXISTS payment_method TEXT,
    ADD COLUMN IF NOT EXISTS duplicate_fingerprint TEXT;

CREATE INDEX IF NOT EXISTS idx_transactions_statement_import_id ON public.transactions(statement_import_id);
CREATE INDEX IF NOT EXISTS idx_transactions_bank_account_id ON public.transactions(bank_account_id);
CREATE INDEX IF NOT EXISTS idx_transactions_user_dup_fp ON public.transactions(user_id, duplicate_fingerprint);

-- 4. ATOMIC SAFE ROLLBACK FUNCTION
-- Deletes ONLY transactions linked to p_import_id owned by the authenticated user.
-- Never removes pre-existing transactions that were merely identified as duplicates.
CREATE OR REPLACE FUNCTION public.rollback_statement_import(p_import_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (select auth.uid());
    v_deleted_count INTEGER := 0;
    v_status TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT import_status INTO v_status
    FROM public.statement_imports
    WHERE id = p_import_id AND user_id = v_uid
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Statement import not found or access denied';
    END IF;

    IF v_status = 'rolled_back' THEN
        RETURN 0;
    END IF;

    DELETE FROM public.transactions
    WHERE statement_import_id = p_import_id
      AND user_id = v_uid;

    GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

    UPDATE public.statement_imports
    SET import_status = 'rolled_back'
    WHERE id = p_import_id
      AND user_id = v_uid;

    RETURN v_deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.rollback_statement_import(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rollback_statement_import(UUID) TO authenticated;
