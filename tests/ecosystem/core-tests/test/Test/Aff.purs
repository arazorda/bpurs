module Test.Aff (runTests) where

import Prelude

import Control.Monad.Error.Class (throwError)
import Control.Parallel (parSequence)
import Data.Array as Array
import Data.Either (Either(..))
import Data.Foldable (foldl)
import Effect.Aff (Aff, Milliseconds(..), attempt, bracket, delay, error, forkAff, joinFiber, killFiber, suspendAff)
import Effect.Aff.AVar as AVar
import Effect.Class (liftEffect)
import Effect.Exception (message)
import Effect.Ref as Ref
import Test.Assert (assertEqual)

runTests :: Aff Int
runTests = do
  -- Basic pure & bind
  v1 <- pure 21 >>= \x -> pure (x * 2)
  liftEffect $ assertEqual { expected: 42, actual: v1 }

  -- Error handling via attempt / throwError
  resErr <- attempt (throwError (error "boom"))
  liftEffect $ assertEqual
    { expected: Left "boom"
    , actual: case resErr of
        Left e -> Left (message e)
        Right (_ :: Int) -> Right 0
    }

  -- Bracket cleanup on error
  cleanedRef <- liftEffect (Ref.new false)
  _ <- attempt $ bracket
    (pure "resource")
    (\_ -> liftEffect (Ref.write true cleanedRef))
    (\_ -> throwError (error "inner-fail"))
  cleaned <- liftEffect (Ref.read cleanedRef)
  liftEffect $ assertEqual { expected: true, actual: cleaned }

  -- Fork & join fibers
  f1 <- forkAff (delay (Milliseconds 5.0) *> pure 100)
  f2 <- forkAff (delay (Milliseconds 5.0) *> pure 23)
  r1 <- joinFiber f1
  r2 <- joinFiber f2
  liftEffect $ assertEqual { expected: 123, actual: r1 + r2 }

  -- Suspend & kill fiber
  ranRef <- liftEffect (Ref.new false)
  suspended <- suspendAff (liftEffect (Ref.write true ranRef))
  killFiber (error "cancelled") suspended
  ran <- liftEffect (Ref.read ranRef)
  liftEffect $ assertEqual { expected: false, actual: ran }

  -- AVar producer/consumer
  av <- AVar.empty
  producer <- forkAff do
    AVar.put 10 av
    AVar.put 20 av
    AVar.put 30 av
  a <- AVar.take av
  b <- AVar.take av
  c <- AVar.take av
  joinFiber producer
  liftEffect $ assertEqual { expected: 60, actual: a + b + c }

  -- Parallel parSequence
  xs <- parSequence (map (\n -> delay (Milliseconds 1.0) *> pure (n * n)) (Array.range 1 6))
  liftEffect $ assertEqual { expected: 91, actual: foldl (+) 0 xs }

  pure 7
