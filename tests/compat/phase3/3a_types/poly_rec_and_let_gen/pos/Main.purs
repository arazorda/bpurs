module Main where

foreign import add1 :: Int -> Int

data Pair a b = Pair a b
data Nested a = Leaf a | Branch (Nested (Pair a a))

-- Explicitly typed polymorphic recursion
depth :: forall a. Nested a -> Int
depth (Leaf _) = 0
depth (Branch n) = add1 (depth n)

sampleTree :: Nested Int
sampleTree = Branch (Branch (Leaf (Pair (Pair 1 2) (Pair 3 4))))

treeDepth :: Int
treeDepth = depth sampleTree

-- Local let/where polymorphic generalization (including capturing outer skolem `a`)
letGen :: Pair Int String
letGen =
  let
    id :: forall a. a -> a
    id x = x
  in
    Pair (id 42) (id "hello")

whereGen :: forall a. a -> Pair (Pair a Boolean) (Pair a Int)
whereGen x = Pair (pairWith true) (pairWith 7)
  where
  pairWith :: forall b. b -> Pair a b
  pairWith y = Pair x y

resWhereGen :: Pair (Pair String Boolean) (Pair String Int)
resWhereGen = whereGen "tag"
