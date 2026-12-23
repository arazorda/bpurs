module Main where

data Pair a b = Pair a b

idA :: forall a. a -> a
idA x = x

idB :: forall b. b -> b
idB x = x

applyBoth :: (forall a. a -> a) -> Pair Int String
applyBoth f = Pair (f 42) (f "ok")

resA :: Pair Int String
resA = applyBoth idA

resB :: Pair Int String
resB = applyBoth idB

-- Nested same-name quantification: outer `a` and inner `a` remain distinct skolems
nestedShadow :: forall a. a -> (forall a. a -> a) -> a
nestedShadow x g = g x

resNested :: Int
resNested = nestedShadow 99 idB
