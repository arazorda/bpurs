module Test.Prelude (runTests) where

import Prelude

import Data.Either (Either(..))
import Data.HeytingAlgebra (implies)
import Data.Maybe (Maybe(..))
import Data.Tuple (Tuple(..))
import Effect (Effect)
import Test.Assert (assertEqual)

data Color = Red | Green | Blue

derive instance eqColor :: Eq Color
derive instance ordColor :: Ord Color

instance showColor :: Show Color where
  show = case _ of
    Red -> "Red"
    Green -> "Green"
    Blue -> "Blue"

runTests :: Effect Int
runTests = do
  -- Semiring / Ring / EuclideanRing / DivisionRing
  assertEqual { expected: 42, actual: 6 * 7 }
  assertEqual { expected: -10, actual: 5 - 15 }
  assertEqual { expected: 3, actual: div 10 3 }
  assertEqual { expected: 1, actual: mod 10 3 }
  assertEqual { expected: -4, actual: div (-10) 3 }
  assertEqual { expected: 2, actual: mod (-10) 3 }
  assertEqual { expected: 6, actual: gcd 48 18 }
  assertEqual { expected: 36, actual: lcm 12 18 }
  -- HeytingAlgebra / BooleanAlgebra
  assertEqual { expected: true, actual: (true && not false) || false }
  assertEqual { expected: false, actual: implies true false }
  assertEqual { expected: true, actual: implies false false }
  -- Eq / Ord / Ordering / Bounded
  assertEqual { expected: LT, actual: compare Red Green }
  assertEqual { expected: GT, actual: compare Blue Red }
  assertEqual { expected: EQ, actual: compare Green Green }
  assertEqual { expected: Green, actual: clamp Red Blue Green }
  assertEqual { expected: true, actual: (top :: Int) > (bottom :: Int) }
  -- Semigroup / Monoid / Category / Semigroupoid
  assertEqual { expected: "abcdef", actual: "abc" <> "def" }
  assertEqual { expected: 15, actual: ((_ + 5) <<< (_ * 2)) 5 }
  assertEqual { expected: 20, actual: ((_ + 5) >>> (_ * 2)) 5 }
  -- Functor / Apply / Applicative / Bind / Monad
  assertEqual { expected: Just 21, actual: map (_ + 1) (Just 20) }
  assertEqual { expected: Just 30, actual: (+) <$> Just 12 <*> Just 18 }
  assertEqual { expected: Nothing, actual: (+) <$> Just 12 <*> Nothing }
  assertEqual { expected: Right 9, actual: (Right 3 >>= \x -> pure (x * x)) :: Either String Int }
  assertEqual { expected: Left "err", actual: (Left "err" >>= \x -> pure (x + 1)) :: Either String Int }
  assertEqual { expected: Tuple "ab" [ 1, 2 ], actual: Tuple "a" [ 1 ] <> Tuple "b" [ 2 ] }
  -- Record Eq / Show / Semigroup
  assertEqual { expected: { a: "hi!", b: [ 1, 2, 3 ] }, actual: { a: "hi", b: [ 1 ] } <> { a: "!", b: [ 2, 3 ] } }
  pure 21
