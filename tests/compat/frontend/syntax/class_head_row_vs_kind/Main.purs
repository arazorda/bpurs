module Main where

-- 1. Class head with kinded binder `(r :: Row Type)` (NO `<=`)
class RowClass :: Row Type -> Constraint
class RowClass (r :: Row Type) where
  rowTag :: Record r -> String

-- 2. Class head with multiple kinded binders and fundep
class KindClass (a :: Type) (b :: Type) | a -> b where
  kindTag :: a -> b

-- 3. Superclass constraint containing a ROW LITERAL `(a :: Int, b :: String)`
--    Parser MUST look ahead past `)` to see `<=` before deciding row vs kind!
class RowClass (a :: Int, b :: String) <= SpecificRow (x :: Type) where
  specificTag :: x -> String

-- 4. Single-label row `(a :: Int)` in superclass constraint vs kinded binder after `<=`
class RowClass (a :: Int) <= SingleRow (x :: Type) where
  singleTag :: x -> String

useSpecific :: forall x. SpecificRow x => x -> String
useSpecific = specificTag

useSingle :: forall x. SingleRow x => x -> String
useSingle = singleTag
