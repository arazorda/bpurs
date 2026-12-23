module Main where

import Data.Eq (class Eq, eq)
import Data.Functor (class Functor, map)
import Data.Generic.Rep (class Generic, from, to)
import Data.Newtype (class Newtype, unwrap, wrap)
import Data.Ord (class Ord, compare)
import Data.Ordering (Ordering)

foreign import add10 :: Int -> Int

data Box a = Empty | Full a
derive instance Eq a => Eq (Box a)
derive instance Ord a => Ord (Box a)
derive instance Functor Box
derive instance Generic (Box a) _

newtype Score = Score Int
derive instance Newtype Score _
derive newtype instance Eq Score
derive newtype instance Ord Score

-- Higher-kinded derive newtype with trailing parameter eta-reduction
newtype MyBox a = MyBox (Box a)
derive newtype instance Functor MyBox

resEqTrue :: Boolean
resEqTrue = eq (Full 5) (Full 5)

resEqFalse :: Boolean
resEqFalse = eq Empty (Full 5)

resOrdBox :: Ordering
resOrdBox = compare Empty (Full 1)

resOrdScore :: Ordering
resOrdScore = compare (Score 10) (Score 20)

resMapBox :: Box Int
resMapBox = map add10 (Full 5)

resMapMyBox :: MyBox Int
resMapMyBox = map add10 (MyBox (Full 7))

resGeneric :: Box Int
resGeneric = to (from (Full 99))

resNewtype :: Int
resNewtype = unwrap (wrap 123 :: Score)
