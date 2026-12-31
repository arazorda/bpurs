module OrderingProbe where
import Prelude
import Data.Array as Array
import Data.Foldable (foldl)
import Data.Map as M
import Data.Maybe (Maybe(..))
import Data.Tuple (Tuple(..), fst)

first :: Int -> Int -> Int
first a b = case M.findMin (M.insert a 1 (M.insert b 2 M.empty)) of
  Just p -> p.key
  Nothing -> 0

built :: Int -> Int -> Int
built a b = case M.findMin (M.fromFoldable [Tuple a 1, Tuple b 2]) of
  Just p -> p.key
  Nothing -> 0

sorted :: Int -> Int -> Array Int
sorted a b = Array.sort [a,b]

testLess :: (Int -> Int -> Boolean) -> Array Boolean
testLess f = [f 1 2, f 2 1]

results :: Array Boolean
results = testLess (<)

ordered :: Int -> Int -> Int
ordered a b =
  let pairs :: Array (Tuple Int Int)
      pairs = M.toUnfoldable (M.fromFoldable [Tuple a 1, Tuple b 2])
  in foldl (\acc t -> acc * 10 + fst t) 0 pairs
