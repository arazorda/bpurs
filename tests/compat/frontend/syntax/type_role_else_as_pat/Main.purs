module Main where

-- Explicit type role declarations
data Roles :: Type -> Type -> Type -> Type
data Roles a b c = Roles a b

type role Roles nominal representational phantom

-- Instance chains (`instance ... else instance ...`) with anonymous and named instances
class Tag a where
  tag :: a -> String

instance tagInt :: Tag Int where
  tag _ = "Int"
else instance Tag String where
  tag _ = "String"
else instance Tag a where
  tag _ = "Other"

-- As-patterns (`x@(Just y)`) and nested as-patterns
data Maybe a = Nothing | Just a

asPatTest :: Maybe Int -> { whole :: Maybe Int, inner :: Int }
asPatTest whole@(Just inner) = { whole, inner }
asPatTest whole@Nothing = { whole, inner: 0 }

-- Instance method type signatures
class Transform a where
  trans :: a -> a

instance Transform Int where
  trans :: Int -> Int
  trans n = n
